import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrincipal } from './auth';

/**
 * Журнал аудита (ТЗ §6.1, W-49). Пишется для любых изменений данных из админки,
 * раскрытия ПДн (pii.unmask), рассылок, изменений справочников.
 * ВНИМАНИЕ: в diff нельзя класть OTP, токены и открытые ПДн (ТЗ §3.5 п.15).
 */
@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async admin(actor: AdminPrincipal, action: string, entityType?: string, entityId?: string, diff?: unknown, reason?: string, ip?: string) {
    await this.prisma.auditLog.create({
      data: { actorType: 'admin', actorId: actor.sub, actorEmail: actor.email, action, entityType, entityId, diff: (diff ?? undefined) as any, reason, ip },
    });
  }

  async user(userId: string, action: string, entityType?: string, entityId?: string, ip?: string) {
    await this.prisma.auditLog.create({ data: { actorType: 'user', actorId: userId, action, entityType, entityId, ip } });
  }

  async system(action: string, entityType?: string, entityId?: string, diff?: unknown) {
    await this.prisma.auditLog.create({ data: { actorType: 'system', action, entityType, entityId, diff: (diff ?? undefined) as any } });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
