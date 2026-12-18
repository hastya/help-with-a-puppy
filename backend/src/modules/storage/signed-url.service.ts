import { Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { CryptoService } from '../../common/crypto.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Подписанные временные ссылки на файлы хранилища (аватары, галерея). Нужны, потому что <img> и <video> в браузере не могут передать
 * заголовок Authorization. Ссылка: /api/v1/files?k=<ключ>&e=<unix-время окончания>&s=<подпись HMAC>. Срок по умолчанию 300 с
 * (ТЗ §2.6.4: presigned URL ≤ 300 с); для видео выдаётся дольше. Подпись строится тем же ключом, что HMAC для email (CryptoService.hmac).
 * В БД (User.avatarUrl, Pet.avatarUrl, PetMedia.fileKey) хранится КЛЮЧ файла, а не готовая ссылка.
 */
@Injectable()
export class SignedUrlService {
  constructor(private crypto: CryptoService) {}

  private signature(key: string, exp: number): string {
    return this.crypto.hmac(`file|${key}|${exp}`);
  }

  sign(key: string | null | undefined, ttlSec = 300): string | null {
    if (!key) return null;
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    return `/api/v1/files?k=${encodeURIComponent(key)}&e=${exp}&s=${this.signature(key, exp)}`;
  }

  verify(key: string, exp: number, sig: string): boolean {
    if (!key || !sig || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
    const a = Buffer.from(this.signature(key, exp));
    const b = Buffer.from(String(sig));
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
