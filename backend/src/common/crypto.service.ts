import { Global, Injectable, Module } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from 'crypto';
import { env } from '../config/env';

/**
 * Криптография для ПДн (ТЗ §5.8):
 *  - encrypt/decrypt — AES-256-GCM для ФИО и email (формат: v1.<iv>.<tag>.<ciphertext>, base64url).
 *    В prod ключ PII_ENC_KEY должен быть DEK, зашифрованным KEK из Yandex KMS / Lockbox (envelope encryption).
 *  - hmac — детерминированный хеш для поиска по email и хранения OTP (код не хранится и не логируется).
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 2.6):
 *  - ИЗМЕНЕНО: у encrypt() добавлена перегрузка типов — для аргумента типа string результат типизирован как string (раньше всегда string | null,
 *    из-за чего присвоение в обязательное поле User.emailEnc давало ошибку компиляции). Поведение не изменилось: пустая строка по-прежнему даёт null,
 *    поэтому для обязательных полей передавайте заведомо непустое значение (email проверяется регулярным выражением).
 */
@Injectable()
export class CryptoService {
  private readonly key = Buffer.from(env.piiEncKey, 'base64');

  constructor() {
    if (this.key.length !== 32) throw new Error('PII_ENC_KEY должен быть 32 байта в base64 (openssl rand -base64 32)');
  }

  encrypt(plain: string): string;
  encrypt(plain: string | null | undefined): string | null;
  encrypt(plain: string | null | undefined): string | null {
    if (plain === null || plain === undefined || plain === '') return null;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
  }

  decrypt(enc: string | null | undefined): string | null {
    if (!enc) return null;
    const [v, iv, tag, ct] = enc.split('.');
    if (v !== 'v1') return null;
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  }

  hmac(value: string): string {
    return createHmac('sha256', env.hmacPepper).update(value).digest('hex');
  }

  static normalizeEmail(email: string) {
    return email.trim().toLowerCase();
  }

  /** a***@mail.ru — маскирование для списков (ПДн не раскрываются без права pii.unmask) */
  static maskEmail(email: string) {
    const [name, domain] = email.split('@');
    return `${name.slice(0, 1)}***@${domain}`;
  }

  /** 6-значный OTP из криптостойкого генератора (ТЗ §2.1.2) */
  otp(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, '0');
  }

  token(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }
}

@Global()
@Module({ providers: [CryptoService], exports: [CryptoService] })
export class CryptoModule {}
