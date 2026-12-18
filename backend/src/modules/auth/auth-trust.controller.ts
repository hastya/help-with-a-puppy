import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import { AuditService } from '../../common/audit.service';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { CryptoService } from '../../common/crypto.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from './auth.service';

const UUID = new ParseUUIDPipe();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRUST_DAYS = 30;
const TRUST_MS = TRUST_DAYS * 86_400_000;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4d): «доверенное устройство» — повторный вход без кода из письма (столбцы UserDevice.trustedAt / trustRevokedAt).
 * Схема: после обычного входа по коду клиент вызывает POST /auth/trust с собственным installId и получает trustToken; при следующем входе
 * POST /auth/trusted/login { email, trustToken } выдаёт токены без кода и новый trustToken (скользящее окно 30 дней, старый токен перестаёт действовать).
 * trustToken = <id устройства>.<HMAC(серверный ключ; userId, id устройства, trustedAt)> — без новых колонок в БД и не JWT (нельзя использовать как access-токен).
 * Отзыв: токен недействителен, если trustRevokedAt заполнен, trustedAt старше 30 дней или не совпадает подпись. Вход требует также совпадения email аккаунта.
 *  - POST   /api/v1/auth/trust { installId } — (авторизованный) пометить устройство доверенным; ≤ 10 раз в час.
 *  - POST   /api/v1/auth/trusted/login { email, trustToken, device? } — вход без кода; ≤ 30 раз в час с одного IP; на любую ошибку отвечает одним и тем же сообщением.
 *  - GET    /api/v1/me/trusted-devices; DELETE /api/v1/me/trusted-devices/:id; POST /api/v1/me/trusted-devices/revoke-all — список и отзыв.
 * Отзыв доверия не завершает текущие сессии (их завершают в настройках → Безопасность), только запрещает вход без кода. Блокировка аккаунта и проверка статуса работают как при входе по коду.
 * AuthController / AuthService не менялись: используется их публичный метод issueTokens.
 */
@ApiTags('auth-trust')
@Controller()
export class AuthTrustController {
  constructor(private prisma: PrismaService, private crypto: CryptoService, private auth: AuthService, private audit: AuditService) {}

  private sign(d: { id: string; userId: string; trustedAt: Date }): string {
    return `${d.id}.${this.crypto.hmac(`trust:${d.userId}:${d.id}:${d.trustedAt.getTime()}`)}`;
  }

  private same(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }

  @ApiBearerAuth()
  @UseGuards(UserAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @Post('auth/trust')
  async trust(@CurrentUser() u: UserPrincipal, @Body() b: { installId?: string }, @ClientIp() ip: string, @Headers('user-agent') ua?: string) {
    const installId = String(b?.installId ?? '').trim();
    if (installId.length < 8 || installId.length > 64) throw new BadRequestException({ code: 'trust.install_id', message: 'Некорректный идентификатор устройства' });
    const now = new Date();
    const d = await this.prisma.userDevice.upsert({
      where: { userId_installId: { userId: u.sub, installId } },
      create: { userId: u.sub, installId, platform: 'web', model: (ua ?? '').slice(0, 120) || undefined, trustedAt: now, trustRevokedAt: null },
      update: { trustedAt: now, trustRevokedAt: null, lastSeenAt: now },
    });
    await this.audit.user(u.sub, 'auth.device_trust', 'user', u.sub, ip);
    return { trustToken: this.sign({ id: d.id, userId: d.userId, trustedAt: now }), expiresAt: new Date(now.getTime() + TRUST_MS) };
  }

  @Throttle({ default: { limit: 30, ttl: 3_600_000 } })
  @Post('auth/trusted/login')
  async trustedLogin(@Body() b: { email?: string; trustToken?: string; device?: { platform?: string; appFlavor?: string } }, @ClientIp() ip: string, @Headers('user-agent') ua?: string) {
    const fail = () => new UnauthorizedException({ code: 'auth.trust_invalid', message: 'Доверие к устройству истекло — войдите по коду из письма' });
    const token = String(b?.trustToken ?? '');
    const id = token.split('.')[0];
    if (!id || !UUID_RE.test(id) || !b?.email) throw fail();
    const d = await this.prisma.userDevice.findUnique({ where: { id }, include: { user: true } });
    if (!d || !d.trustedAt || d.trustRevokedAt || d.trustedAt.getTime() + TRUST_MS < Date.now()) throw fail();
    if (!this.same(token, this.sign({ id: d.id, userId: d.userId, trustedAt: d.trustedAt }))) throw fail();
    if (d.user.emailHash !== this.crypto.hmac(CryptoService.normalizeEmail(String(b.email)))) throw fail();
    if (d.user.status === 'blocked') throw new UnauthorizedException({ code: 'auth.blocked', message: 'Аккаунт заблокирован. Обратитесь в поддержку' });
    if (d.user.status === 'pending_deletion') {
      await this.prisma.user.update({ where: { id: d.userId }, data: { status: 'active', deletionRequestedAt: null, deletionScheduledAt: null } });
    }
    const now = new Date();
    await this.prisma.userDevice.update({ where: { id: d.id }, data: { trustedAt: now, lastSeenAt: now } });
    const tokens = await this.auth.issueTokens(d.userId, { installId: d.installId, platform: b.device?.platform ?? d.platform, appFlavor: b.device?.appFlavor }, ip, ua);
    await this.audit.user(d.userId, 'auth.trusted_login', 'user', d.userId, ip);
    return { ...tokens, trustToken: this.sign({ id: d.id, userId: d.userId, trustedAt: now }), isNewUser: false, onboardingCompleted: !!d.user.onboardingCompletedAt };
  }

  @ApiBearerAuth()
  @UseGuards(UserAuthGuard)
  @Get('me/trusted-devices')
  async list(@CurrentUser() u: UserPrincipal) {
    const rows = await this.prisma.userDevice.findMany({
      where: { userId: u.sub, trustRevokedAt: null, trustedAt: { gte: new Date(Date.now() - TRUST_MS) } },
      orderBy: { trustedAt: 'desc' },
    });
    return rows.map((d) => ({ id: d.id, installId: d.installId, platform: d.platform, model: d.model, lastSeenAt: d.lastSeenAt, trustedAt: d.trustedAt, expiresAt: new Date(d.trustedAt!.getTime() + TRUST_MS) }));
  }

  @ApiBearerAuth()
  @UseGuards(UserAuthGuard)
  @Delete('me/trusted-devices/:id')
  async revoke(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @ClientIp() ip: string) {
    await this.prisma.userDevice.updateMany({ where: { id, userId: u.sub }, data: { trustRevokedAt: new Date() } });
    await this.audit.user(u.sub, 'auth.device_untrust', 'user', u.sub, ip);
    return { ok: true };
  }

  @ApiBearerAuth()
  @UseGuards(UserAuthGuard)
  @Post('me/trusted-devices/revoke-all')
  async revokeAll(@CurrentUser() u: UserPrincipal, @ClientIp() ip: string) {
    const r = await this.prisma.userDevice.updateMany({ where: { userId: u.sub, trustedAt: { not: null }, trustRevokedAt: null }, data: { trustRevokedAt: new Date() } });
    await this.audit.user(u.sub, 'auth.device_untrust_all', 'user', u.sub, ip);
    return { ok: true, revoked: r.count };
  }
}
