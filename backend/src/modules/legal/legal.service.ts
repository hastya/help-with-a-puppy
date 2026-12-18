import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА:
 * Юридические документы с версиями (terms — оферта, privacy — политика/ПДн). Ровно одна опубликованная версия на документ
 * (публикация делается в транзакции — см. admin-legal.controller.ts). Пользователь «должен подтвердить» документ, если его
 * последнее согласие (UserConsent, action=granted) по этому docType не совпадает с versionLabel опубликованной версии.
 * Версия-заглушка «1.0» (без PDF) создана миграцией 20261218000400 — на неё ссылаются все старые согласия.
 */
export const LEGAL_TYPES = ['terms', 'privacy'] as const;
export type LegalType = (typeof LEGAL_TYPES)[number];

export function isLegalType(v: string): v is LegalType {
  return (LEGAL_TYPES as readonly string[]).includes(v);
}

export interface PublishedDoc {
  type: LegalType;
  titleRu: string;
  versionId: string;
  versionLabel: string;
  hasFile: boolean;
  publishedAt: Date | null;
}

@Injectable()
export class LegalService {
  constructor(private prisma: PrismaService) {}

  private view(d: PublishedDoc) {
    return { ...d, fileUrl: d.hasFile ? `/api/v1/legal/${d.type}/file` : null };
  }

  /** Опубликованные версии всех документов */
  async published(): Promise<PublishedDoc[]> {
    const rows = await this.prisma.legalDocumentVersion.findMany({ where: { status: 'published' }, include: { document: true } });
    return rows
      .map((r) => ({ type: r.document.type as LegalType, titleRu: r.document.titleRu, versionId: r.id, versionLabel: r.versionLabel, hasFile: !!r.fileKey, publishedAt: r.publishedAt }))
      .sort((a, b) => a.type.localeCompare(b.type));
  }

  async publishedView() {
    return (await this.published()).map((d) => this.view(d));
  }

  /** Номер опубликованной версии для UserConsent.docVersion (запасное значение «1.0», если миграция ещё не применена) */
  async versionLabel(type: string): Promise<string> {
    const row = await this.prisma.legalDocumentVersion.findFirst({ where: { status: 'published', document: { type } }, select: { versionLabel: true } });
    return row?.versionLabel ?? '1.0';
  }

  /** Документы, которые пользователю нужно подтвердить снова (опубликована новая версия) */
  async required(userId: string) {
    const docs = await this.published();
    const out: ReturnType<LegalService['view']>[] = [];
    for (const d of docs) {
      const last = await this.prisma.userConsent.findFirst({ where: { userId, docType: d.type, action: 'granted' }, orderBy: { occurredAt: 'desc' } });
      if (!last || last.docVersion !== d.versionLabel) out.push(this.view(d));
    }
    return out;
  }

  /** Фиксация согласия с текущей опубликованной версией (журнал UserConsent: версия, IP, user-agent, источник) */
  async accept(userId: string, types: unknown, ip: string, ua: string | undefined, source: string) {
    const list = Array.isArray(types) ? types.map(String).filter(isLegalType) : [];
    if (!list.length) throw new BadRequestException({ code: 'legal.types', message: 'Укажите документы: terms, privacy' });
    const docs = await this.published();
    for (const t of Array.from(new Set(list))) {
      const d = docs.find((x) => x.type === t);
      if (!d) continue;
      const last = await this.prisma.userConsent.findFirst({ where: { userId, docType: t, action: 'granted' }, orderBy: { occurredAt: 'desc' } });
      if (last?.docVersion === d.versionLabel) continue;
      await this.prisma.userConsent.create({ data: { userId, docType: t, docVersion: d.versionLabel, action: 'granted', ip, userAgent: ua, source } });
    }
    return { required: await this.required(userId) };
  }
}
