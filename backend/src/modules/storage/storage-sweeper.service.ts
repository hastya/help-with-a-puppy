import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from './storage.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_AGE_MS = 24 * 3600_000;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Ежедневная (03:30) очистка файлов удалённых записей. Файлы лежат в users/<userId>/... и pets/<petId>/...; если пользователя или питомца
 * больше нет в БД (удалены из админки навсегда или cron'ом через 30 дней), каталог удаляется. Записи с deletedAt (мягкое удаление,
 * 30 дней на восстановление) в БД ещё есть — их файлы не трогаются. Каталоги моложе 24 часов пропускаются (защита от гонок при создании).
 * Такой подход не требует правок мест удаления (admin-users-v020, jobs): файлы убираются независимо от того, кто удалил запись.
 * Работает только с local-драйвером (для S3 listDirs возвращает пустой список — заменить на lifecycle-правила бакета).
 */
@Injectable()
export class StorageSweeperService {
  private readonly log = new Logger(StorageSweeperService.name);

  constructor(private storage: StorageService, private prisma: PrismaService) {}

  @Cron('30 3 * * *')
  async sweep() {
    try {
      const users = await this.sweepKind('users', async (ids) => (await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((x) => x.id));
      const pets = await this.sweepKind('pets', async (ids) => (await this.prisma.pet.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((x) => x.id));
      if (users + pets > 0) this.log.log(`Удалены файлы несуществующих записей: пользователей ${users}, питомцев ${pets}`);
    } catch (e) {
      this.log.warn(`Очистка файлов не выполнена: ${(e as Error).message}`);
    }
  }

  async sweepKind(prefix: string, existing: (ids: string[]) => Promise<string[]>): Promise<number> {
    const dirs = (await this.storage.listDirs(prefix)).filter((d) => UUID_RE.test(d.name) && Date.now() - d.mtimeMs > MIN_AGE_MS);
    let removed = 0;
    for (let i = 0; i < dirs.length; i += 500) {
      const chunk = dirs.slice(i, i + 500);
      const alive = new Set(await existing(chunk.map((d) => d.name)));
      for (const d of chunk) {
        if (alive.has(d.name)) continue;
        await this.storage.removeDir(`${prefix}/${d.name}`);
        removed++;
      }
    }
    return removed;
  }
}
