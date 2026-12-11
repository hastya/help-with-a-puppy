import { Global, Injectable, Module } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { env } from '../../config/env';

/**
 * Абстракция файлового хранилища.
 *  - local (dev, локальный ПК): файлы в каталоге UPLOAD_DIR (по умолчанию backend/uploads).
 *  - s3 (prod): Yandex Object Storage, приватный бакет, SSE-KMS, presigned URL ≤300 с (ТЗ §2.6.4).
 *    TODO при переносе на сервер: реализовать S3Driver на @aws-sdk/client-s3
 *    (endpoint https://storage.yandexcloud.net, region ru-central1) и переключить STORAGE_DRIVER=s3.
 *    Интерфейс put/get/remove менять не нужно — вызывающий код останется прежним.
 */
@Injectable()
export class StorageService {
  private root = path.resolve(env.uploadDir);

  async put(prefix: string, originalName: string, data: Buffer): Promise<string> {
    if (env.storageDriver !== 'local') throw new Error('S3-драйвер ещё не подключён — см. комментарий в storage.service.ts');
    const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
    const key = `${prefix}/${randomUUID()}${ext}`;
    const full = path.join(this.root, key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
    return key;
  }

  async get(key: string): Promise<Buffer> {
    const full = path.join(this.root, key);
    if (!full.startsWith(this.root)) throw new Error('invalid key'); // защита от path traversal
    return fs.readFile(full);
  }

  async remove(key: string) {
    await fs.rm(path.join(this.root, key), { force: true });
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
