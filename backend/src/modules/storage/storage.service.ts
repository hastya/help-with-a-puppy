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
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этап 2.5):
 *  - ИЗМЕНЕНО: проверка пути (защита от path traversal) вынесена в resolve() и применяется ко всем методам (раньше — только в get()).
 *  - ДОБАВЛЕНО: absolutePath() (отдача файла с поддержкой Range для видео), exists(), listDirs() и removeDir() (очистка файлов удалённых записей).
 *  - ВАЖНО при переносе на сервер: каталог UPLOAD_DIR должен лежать на постоянном томе (docker volume / отдельный диск) и входить в резервное копирование.
 */
@Injectable()
export class StorageService {
  private root = path.resolve(env.uploadDir);

  /** v0.2.0 ДОБАВЛЕНО: безопасное преобразование ключа в путь внутри корня хранилища */
  private resolve(key: string): string {
    const full = path.resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error('invalid key'); // защита от path traversal
    return full;
  }

  async put(prefix: string, originalName: string, data: Buffer): Promise<string> {
    if (env.storageDriver !== 'local') throw new Error('S3-драйвер ещё не подключён — см. комментарий в storage.service.ts');
    const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
    const key = `${prefix}/${randomUUID()}${ext}`;
    const full = this.resolve(key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, data);
    return key;
  }

  async get(key: string): Promise<Buffer> {
    return fs.readFile(this.resolve(key));
  }

  async remove(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }

  /** v0.2.0 ДОБАВЛЕНО: абсолютный путь файла (только local-драйвер) — для res.sendFile с Range */
  absolutePath(key: string): string {
    return this.resolve(key);
  }

  /** v0.2.0 ДОБАВЛЕНО */
  async exists(key: string): Promise<boolean> {
    try {
      return (await fs.stat(this.resolve(key))).isFile();
    } catch {
      return false;
    }
  }

  /** v0.2.0 ДОБАВЛЕНО: подкаталоги первого уровня (например, users/<id>, pets/<id>) с временем изменения. Для S3 вернёт пустой список. */
  async listDirs(prefix: string): Promise<{ name: string; mtimeMs: number }[]> {
    if (env.storageDriver !== 'local') return [];
    try {
      const base = this.resolve(prefix);
      const entries = await fs.readdir(base, { withFileTypes: true });
      const out: { name: string; mtimeMs: number }[] = [];
      for (const e of entries) if (e.isDirectory()) out.push({ name: e.name, mtimeMs: (await fs.stat(path.join(base, e.name))).mtimeMs });
      return out;
    } catch {
      return [];
    }
  }

  /** v0.2.0 ДОБАВЛЕНО: удалить каталог со всем содержимым */
  async removeDir(prefix: string) {
    await fs.rm(this.resolve(prefix), { recursive: true, force: true });
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
