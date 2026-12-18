import { Body, Controller, Get, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { hash, verify } from '@node-rs/argon2';
import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';
import { AdminAuthGuard, AdminPrincipal, ClientIp, CurrentAdmin } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { CryptoService } from '../../common/crypto.service';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';

authenticator.options = { window: 1 }; // допускается ±30 с рассинхронизации часов

/**
 * Вход в веб-админку (W-01/W-02): email + пароль → TOTP 2FA (обязательна, ТЗ §6.1).
 *  1. POST /admin/auth/login → { step: '2fa', challenge } если 2FA подключена,
 *     или { step: '2fa_setup', challenge, otpauthUrl, qrDataUrl } при первом входе.
 *  2. POST /admin/auth/2fa { challenge, code } → { accessToken, admin }.
 * challenge — короткоживущий JWT (5 мин), сам по себе доступа к API не даёт.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле:
 *  - ДОБАВЛЕНО: resolvePerms() — права сотрудника собираются из AdminRole по кодам из AdminUser.roles (объединение по всем ролям).
 *  - ИЗМЕНЕНО: issue() кладёт perms в JWT и в ответ (admin.perms); me() возвращает актуальные perms из БД.
 *  - Остальная логика входа/2FA/смены пароля без изменений.
 */
@ApiTags('admin-auth')
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private prisma: PrismaService, private jwt: JwtService, private crypto: CryptoService, private audit: AuditService) {}

  /** v0.2.0 ДОБАВЛЕНО: объединение прав всех ролей сотрудника (роль с кодом из AdminUser.roles ↔ AdminRole.code) */
  private async resolvePerms(roles: string[]): Promise<string[]> {
    const rows = await this.prisma.adminRole.findMany({ where: { code: { in: roles } }, select: { permissions: true } });
    return [...new Set(rows.flatMap((r) => r.permissions))];
  }

  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @Post('login')
  async login(@Body() b: { email: string; password: string }, @ClientIp() ip: string) {
    const admin = await this.prisma.adminUser.findUnique({ where: { email: (b.email ?? '').trim().toLowerCase() } });
    const ok = admin && admin.isActive && (!admin.accessUntil || admin.accessUntil > new Date()) && (await verify(admin.passwordHash, b.password ?? ''));
    if (!ok) throw new UnauthorizedException({ code: 'admin.invalid_credentials', message: 'Неверный email или пароль' });

    if (!env.adminTotpRequired && !admin.totpEnabled) {
      // Только для локальной разработки (ADMIN_TOTP_REQUIRED=false). В production запрещено — см. env.ts
      return this.issue(admin, ip);
    }
    const challenge = this.jwt.sign({ sub: admin.id, typ: 'admin_challenge' }, { expiresIn: 300 });
    if (admin.totpEnabled && admin.totpSecret) return { step: '2fa', challenge };

    const secret = authenticator.generateSecret();
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { totpSecret: this.crypto.encrypt(secret) } });
    const otpauthUrl = authenticator.keyuri(admin.email, 'Help with a pet Admin', secret);
    return { step: '2fa_setup', challenge, otpauthUrl, secret, qrDataUrl: await QRCode.toDataURL(otpauthUrl) };
  }

  @Throttle({ default: { limit: 10, ttl: 900_000 } })
  @Post('2fa')
  async twoFa(@Body() b: { challenge: string; code: string }, @ClientIp() ip: string) {
    let sub: string;
    try {
      const p: any = this.jwt.verify(b.challenge);
      if (p.typ !== 'admin_challenge') throw new Error();
      sub = p.sub;
    } catch {
      throw new UnauthorizedException({ code: 'admin.challenge_expired', message: 'Время на ввод кода истекло, войдите заново' });
    }
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: sub } });
    const secret = this.crypto.decrypt(admin.totpSecret);
    if (!secret || !authenticator.check(String(b.code ?? '').replace(/\s/g, ''), secret)) throw new UnauthorizedException({ code: 'admin.totp_invalid', message: 'Неверный код из приложения-аутентификатора' });
    if (!admin.totpEnabled) await this.prisma.adminUser.update({ where: { id: admin.id }, data: { totpEnabled: true } });
    return this.issue(admin, ip);
  }

  private async issue(admin: { id: string; email: string; roles: string[]; fullName: string }, ip: string) {
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    const perms = await this.resolvePerms(admin.roles); // v0.2.0 ДОБАВЛЕНО
    const principal: AdminPrincipal = { sub: admin.id, typ: 'admin', roles: admin.roles, email: admin.email, perms }; // v0.2.0 ИЗМЕНЕНО: + perms
    await this.audit.admin(principal, 'admin.login', 'admin', admin.id, undefined, undefined, ip);
    return { step: 'done', accessToken: this.jwt.sign(principal, { expiresIn: env.adminAccessTtlSec }), admin: { id: admin.id, email: admin.email, fullName: admin.fullName, roles: admin.roles, perms } };
  }

  @UseGuards(AdminAuthGuard)
  @Get('me')
  async me(@CurrentAdmin() a: AdminPrincipal) {
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: a.sub } });
    const perms = await this.resolvePerms(admin.roles); // v0.2.0 ДОБАВЛЕНО: актуальные права из БД
    return { id: admin.id, email: admin.email, fullName: admin.fullName, roles: admin.roles, perms, totpEnabled: admin.totpEnabled, lastLoginAt: admin.lastLoginAt };
  }

  /** Смена пароля (W-57). Минимум 10 символов. */
  @UseGuards(AdminAuthGuard)
  @Post('password')
  async password(@CurrentAdmin() a: AdminPrincipal, @Body() b: { current: string; next: string }) {
    const admin = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: a.sub } });
    if (!(await verify(admin.passwordHash, b.current ?? ''))) throw new UnauthorizedException({ code: 'admin.invalid_password', message: 'Текущий пароль неверен' });
    if ((b.next ?? '').length < 10) throw new UnauthorizedException({ code: 'admin.weak_password', message: 'Новый пароль — не менее 10 символов' });
    await this.prisma.adminUser.update({ where: { id: a.sub }, data: { passwordHash: await hash(b.next) } });
    await this.audit.admin(a, 'admin.password_changed', 'admin', a.sub);
    return { ok: true };
  }
}
