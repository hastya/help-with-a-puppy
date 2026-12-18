import { BadRequestException, HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { randomUUID } from 'crypto';
import { CryptoService } from '../../common/crypto.service';
import { AuditService } from '../../common/audit.service';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { LegalService, isLegalType } from '../legal/legal.service';
import { MailService } from '../mail/mail.service';

const OTP_TTL_SEC = 300;
const RESEND_SEC = 60;

export interface DeviceInfo {
  installId?: string;
  platform?: string;
  appVersion?: string;
  appFlavor?: string;
  model?: string;
  osVersion?: string;
}

/**
 * Авторизация пользователей (ТЗ §2.1): Email + OTP, сессии с ротацией refresh, recovery-коды.
 *
 * v0.2.0 (этап 4.1): requestOtp теперь возвращает isNewUser (есть ли уже аккаунт с этим e-mail) — клиент показывает согласия
 * только новым пользователям. Блокировка и статусы аккаунта здесь не раскрываются.
 * v0.2.0 (этап 4.2): при регистрации docVersion для terms/privacy берётся из опубликованной версии соглашения (LegalService),
 * а не зашитое '1.0'. Для marketing/analytics остаётся '1.0' (PDF-документа у них нет).
 *
 * ДЛЯ РАЗРАБОТЧИКА — подключение Яндекс ID / VK ID / Google (волна MVP по ТЗ):
 *   добавить OAuthController: /auth/oauth/:provider/start (state+nonce+PKCE S256 → oauth_attempts)
 *   и /auth/oauth/:provider/callback (обмен кода ТОЛЬКО на бэкенде, валидация id_token по JWKS).
 *   Провайдерские access/refresh-токены НЕ сохранять — только provider_sub + email.
 *   Ключи (client_id/secret) задаются в /settings/integrations админки или переменных окружения.
 */
@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private crypto: CryptoService, private jwt: JwtService, private mail: MailService, private audit: AuditService, private legal: LegalService) {}

  /** Шаг 1: запрос кода. Лимиты: resend ≥60 с, ≤5/час на email (ТЗ §2.1.2). */
  async requestOtp(emailRaw: string, ip: string, deviceId?: string) {
    const email = CryptoService.normalizeEmail(emailRaw);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException({ code: 'auth.invalid_email', message: 'Некорректный email' });
    const targetHash = this.crypto.hmac(email);

    // Демо-аккаунт для модерации RuStore: фиксированный код, лимиты не применяются (модераторы входят многократно)
    const isReview = !!(env.reviewEmail && env.reviewOtp && email === env.reviewEmail);
    const last = isReview ? null : await this.prisma.otpCode.findFirst({ where: { targetHash }, orderBy: { createdAt: 'desc' } });
    if (last && Date.now() - last.createdAt.getTime() < RESEND_SEC * 1000) {
      const wait = Math.ceil((RESEND_SEC * 1000 - (Date.now() - last.createdAt.getTime())) / 1000);
      throw new HttpException({ code: 'auth.otp_resend_too_early', message: `Повторная отправка через ${wait} с`, retryAfter: wait }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const hourCount = isReview ? 0 : await this.prisma.otpCode.count({ where: { targetHash, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
    if (hourCount >= 5) throw new HttpException({ code: 'auth.otp_rate_limited', message: 'Слишком много запросов кода. Попробуйте через час' }, HttpStatus.TOO_MANY_REQUESTS);

    const code = isReview ? env.reviewOtp! : this.crypto.otp();
    await this.prisma.otpCode.create({
      data: { targetHash, codeHash: this.crypto.hmac(`${targetHash}:${code}`), expiresAt: new Date(Date.now() + OTP_TTL_SEC * 1000), requestIp: ip, deviceId },
    });
    if (!isReview) {
      await this.mail.send('otp_login', email, `Код входа: ${code}`,
        `Ваш код для входа в Help with a pet: ${code}\nКод действует 5 минут. Если вы не запрашивали код — просто проигнорируйте письмо.`,
        `<div style="font-family:sans-serif"><h2>Help with a pet</h2><p>Ваш код для входа:</p><p style="font-size:32px;letter-spacing:6px;font-weight:bold">${code}</p><p>Код действует 5 минут.</p></div>`);
    }
    // v0.2.0: признак «новый пользователь» для клиента (показ согласий только при регистрации)
    const existing = await this.prisma.user.findUnique({ where: { emailHash: targetHash }, select: { id: true } });
    return { ttlSec: OTP_TTL_SEC, resendSec: RESEND_SEC, isNewUser: !existing };
  }

  /** Шаг 2: проверка кода → создание/поиск аккаунта → выдача токенов. 5 попыток на код. */
  async verifyOtp(emailRaw: string, code: string, consents: string[] | undefined, device: DeviceInfo, ip: string, ua?: string) {
    const email = CryptoService.normalizeEmail(emailRaw);
    const targetHash = this.crypto.hmac(email);
    const otp = await this.prisma.otpCode.findFirst({ where: { targetHash, consumedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!otp || otp.expiresAt < new Date() || otp.attemptsLeft <= 0) throw new UnauthorizedException({ code: 'auth.otp_expired', message: 'Код истёк — запросите новый' });
    if (otp.codeHash !== this.crypto.hmac(`${targetHash}:${code.trim()}`)) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attemptsLeft: { decrement: 1 } } });
      throw new UnauthorizedException({ code: 'auth.otp_invalid', message: `Неверный код. Осталось попыток: ${otp.attemptsLeft - 1}` });
    }
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });

    let user = await this.prisma.user.findUnique({ where: { emailHash: targetHash } });
    const isNew = !user;
    if (!user) {
      // Обязательные согласия (ТЗ §5.4): оферта+политика и обработка ПДн — без них аккаунт не создаётся
      const required = ['terms', 'privacy'];
      if (!required.every((r) => consents?.includes(r))) throw new BadRequestException({ code: 'auth.consents_required', message: 'Необходимо принять оферту и согласие на обработку ПДн' });
      // v0.2.0 (4.2): версия документа — из опубликованной версии соглашения; для marketing/analytics — '1.0'
      const consentRows = await Promise.all(consents!.map(async (c) => ({
        docType: c, docVersion: isLegalType(c) ? await this.legal.versionLabel(c) : '1.0', action: 'granted', ip, userAgent: ua, source: device.platform ?? 'web',
      })));
      user = await this.prisma.user.create({
        data: {
          emailEnc: this.crypto.encrypt(email)!, emailHash: targetHash, emailMasked: CryptoService.maskEmail(email),
          settings: { create: { marketingPushOptIn: consents!.includes('marketing'), analyticsOptIn: consents!.includes('analytics'), crossBorderPushOptIn: consents!.includes('cross_border_push') } },
          consents: { create: consentRows },
        },
      });
      await this.audit.user(user.id, 'user.register', 'user', user.id, ip);
    }
    if (user.status === 'blocked') throw new UnauthorizedException({ code: 'auth.blocked', message: 'Аккаунт заблокирован. Обратитесь в поддержку' });
    if (user.status === 'pending_deletion') {
      // Вход в grace-период отменяет удаление (ТЗ §5.7)
      user = await this.prisma.user.update({ where: { id: user.id }, data: { status: 'active', deletionRequestedAt: null, deletionScheduledAt: null } });
    }
    const tokens = await this.issueTokens(user.id, device, ip, ua);
    return { ...tokens, isNewUser: isNew, onboardingCompleted: !!user.onboardingCompletedAt };
  }

  /** Выдача пары токенов + регистрация устройства. Лимит 5 активных сессий (старейшая отзывается). */
  async issueTokens(userId: string, device: DeviceInfo, ip?: string, ua?: string, familyId: string = randomUUID()) {
    let deviceId: string | undefined;
    if (device.installId) {
      const d = await this.prisma.userDevice.upsert({
        where: { userId_installId: { userId, installId: device.installId } },
        create: { userId, installId: device.installId, platform: device.platform ?? 'android', appVersion: device.appVersion, appFlavor: device.appFlavor, model: device.model, osVersion: device.osVersion },
        update: { lastSeenAt: new Date(), appVersion: device.appVersion, appFlavor: device.appFlavor },
      });
      deviceId = d.id;
    }
    const refresh = this.crypto.token(32);
    const session = await this.prisma.authSession.create({
      data: { userId, deviceId, familyId, refreshTokenHash: this.crypto.hmac(refresh), expiresAt: new Date(Date.now() + env.refreshTtlDays * 86_400_000), ip, userAgent: ua },
    });
    const active = await this.prisma.authSession.findMany({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { issuedAt: 'desc' } });
    if (active.length > 5) {
      await this.prisma.authSession.updateMany({ where: { id: { in: active.slice(5).map((s) => s.id) } }, data: { revokedAt: new Date(), revokeReason: 'session_limit' } });
    }
    await this.prisma.user.update({ where: { id: userId }, data: { lastActiveAt: new Date() } });
    const accessToken = this.jwt.sign({ sub: userId, typ: 'user', sid: session.id }, { expiresIn: env.accessTtlSec });
    return { accessToken, refreshToken: refresh, expiresIn: env.accessTtlSec };
  }

  /** Ротация refresh при каждом использовании + reuse detection (отзыв всей семьи токенов) */
  async refresh(refreshToken: string, ip?: string, ua?: string) {
    const s = await this.prisma.authSession.findUnique({ where: { refreshTokenHash: this.crypto.hmac(refreshToken) } });
    if (!s || s.expiresAt < new Date()) throw new UnauthorizedException({ code: 'auth.refresh_invalid', message: 'Сессия истекла' });
    if (s.revokedAt) {
      await this.prisma.authSession.updateMany({ where: { familyId: s.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'reuse_detected' } });
      await this.audit.system('security.refresh_reuse', 'user', s.userId);
      throw new UnauthorizedException({ code: 'auth.refresh_reuse', message: 'Обнаружено повторное использование токена. Войдите снова' });
    }
    await this.prisma.authSession.update({ where: { id: s.id }, data: { revokedAt: new Date(), revokeReason: 'rotated' } });
    const dev = s.deviceId ? await this.prisma.userDevice.findUnique({ where: { id: s.deviceId } }) : null;
    return this.issueTokens(s.userId, { installId: dev?.installId }, ip, ua, s.familyId);
  }

  async logout(refreshToken: string) {
    await this.prisma.authSession.updateMany({ where: { refreshTokenHash: this.crypto.hmac(refreshToken), revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'logout' } });
    return { ok: true };
  }

  /** 10 recovery-кодов по 10 символов, argon2id, показываются один раз (ТЗ §2.1.6) */
  async generateRecoveryCodes(userId: string) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const codes = Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join(''));
    const batchId = randomUUID();
    await this.prisma.$transaction([
      this.prisma.recoveryCode.deleteMany({ where: { userId } }),
      this.prisma.recoveryCode.createMany({ data: await Promise.all(codes.map(async (c) => ({ userId, batchId, codeHash: await argonHash(c) }))) }),
    ]);
    return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  }

  async loginWithRecovery(emailRaw: string, codeRaw: string, device: DeviceInfo, ip: string, ua?: string) {
    const email = CryptoService.normalizeEmail(emailRaw);
    const user = await this.prisma.user.findUnique({ where: { emailHash: this.crypto.hmac(email) }, include: { recoveryCodes: { where: { usedAt: null } } } });
    const code = codeRaw.replace(/[-\s]/g, '').toUpperCase();
    if (user) {
      for (const rc of user.recoveryCodes) {
        if (await argonVerify(rc.codeHash, code)) {
          await this.prisma.recoveryCode.update({ where: { id: rc.id }, data: { usedAt: new Date() } });
          await this.audit.user(user.id, 'auth.recovery_code_used', 'user', user.id, ip);
          return { ...(await this.issueTokens(user.id, device, ip, ua)), isNewUser: false, onboardingCompleted: !!user.onboardingCompletedAt };
        }
      }
    }
    throw new UnauthorizedException({ code: 'auth.recovery_invalid', message: 'Неверный email или код восстановления' });
  }
}
