import { Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { CryptoService } from '../../common/crypto.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Подписанные временные ссылки на файлы хранилища (аватары, галерея). Нужны, потому что <img> и <video> в браузере не могут передать
 * заголовок Authorization. Ссылка: /api/v1/files?k=<ключ>&e=<unix-время окончания>&s=<подпись HMAC>. Срок по умолчанию 300 с
 * (ТЗ §2.6.4: presigned URL ≤ 300 с); для видео выдаётся дольше. Подпись строится тем же ключом, что HMAC для email (CryptoService.hmac).
 * В БД (User.avatarUrl, Pet.avatarUrl, PetMedia.fileKey) хранится КЛЮЧ файла, а не готовая ссылка.
 *
 * [v0.2.0] этап 2.7 — ДОБАВЛЕНО: signStable(). Для списков в приложении и web ссылка должна быть одинаковой при повторных запросах
 * (иначе кэш изображений на клиенте не работает и аватары перезагружаются каждый раз): срок окончания округляется до границы часа,
 * поэтому в течение часа выдаётся одна и та же ссылка, а минимальный срок действия не меньше ttlSec. Значения, уже являющиеся
 * внешней ссылкой (http/https), возвращаются как есть.
 */
@Injectable()
export class SignedUrlService {
  constructor(private crypto: CryptoService) {}

  private signature(key: string, exp: number): string {
    return this.crypto.hmac(`file|${key}|${exp}`);
  }

  private build(key: string, exp: number): string {
    return `/api/v1/files?k=${encodeURIComponent(key)}&e=${exp}&s=${this.signature(key, exp)}`;
  }

  sign(key: string | null | undefined, ttlSec = 300): string | null {
    if (!key) return null;
    return this.build(key, Math.floor(Date.now() / 1000) + ttlSec);
  }

  /** v0.2.0 ДОБАВЛЕНО: стабильная ссылка (для аватаров в списках) */
  signStable(key: string | null | undefined, ttlSec = 3600, bucketSec = 3600): string | null {
    if (!key) return null;
    if (key.startsWith('http://') || key.startsWith('https://')) return key;
    const now = Math.floor(Date.now() / 1000);
    return this.build(key, (Math.floor(now / bucketSec) + 1) * bucketSec + ttlSec);
  }

  verify(key: string, exp: number, sig: string): boolean {
    if (!key || !sig || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
    const a = Buffer.from(this.signature(key, exp));
    const b = Buffer.from(String(sig));
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
