import { Global, Injectable, Logger, Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { env } from '../../config/env';

/**
 * Транзакционная почта — ТОЛЬКО закрытый whitelist из 7 типов (ТЗ §2.1.8).
 * Маркетинг и дайджесты по email запрещены — только push.
 *
 * DEV: письма уходят в Mailpit (http://localhost:8025), реальная отправка не происходит.
 * PROD: SMTP РФ-провайдера (например, Яндекс 360 / Unisender Go / Mail.ru для бизнеса).
 *       TODO: второй провайдер с failover после 3 ошибок подряд (ТЗ §2.1.8).
 */
export const EMAIL_TYPES = ['otp_login', 'otp_identifier_change', 'security_alert', 'sharing_invite', 'ownership_transfer', 'account_deletion', 'privacy_request_response'] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];

@Injectable()
export class MailService {
  private log = new Logger('Mail');
  private transport = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPass } : undefined,
  });

  async send(type: EmailType, to: string, subject: string, text: string, html?: string) {
    if (!EMAIL_TYPES.includes(type)) throw new Error(`Тип письма ${type} не входит в whitelist`);
    try {
      await this.transport.sendMail({ from: env.mailFrom, to, subject, text, html, headers: { 'X-HWP-Type': type } });
      this.log.log(`email sent type=${type}`); // адрес и содержимое не логируются
    } catch (e) {
      this.log.error(`email failed type=${type}: ${e.message}`);
      throw e;
    }
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
