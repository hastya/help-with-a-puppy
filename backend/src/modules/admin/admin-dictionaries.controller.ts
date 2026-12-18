import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AdminAuthGuard, AdminPrincipal, CurrentAdmin, hasPerm } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { DICTIONARIES as BASE_DICTIONARIES, DictionaryDef } from './dictionaries.config';
import { withV020 } from './dictionaries.v020';

/**
 * v0.2.0 ИЗМЕНЕНО: список справочников = базовый (dictionaries.config.ts) + дополнения версии 0.2.0 (dictionaries.v020.ts).
 * Базовый файл не менялся.
 */
const DICTIONARIES: DictionaryDef[] = withV020(BASE_DICTIONARIES);

/**
 * Универсальный CRUD справочников для админки (W-09…W-29, W-50/51).
 * Описание полей — в dictionaries.config.ts и dictionaries.v020.ts. Каждое изменение пишется в журнал аудита.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле:
 *  - ИЗМЕНЕНО: DICTIONARIES собирается через withV020().
 *  - ИЗМЕНЕНО: canEdit() — дополнительно разрешает редактирование по праву 'dict.<имя>.edit' (или маске 'dict.*'),
 *    чтобы роли, созданные в админке, могли редактировать справочники без правки кода.
 *  - ДОБАВЛЕНО: защита системных ролей (AdminRole.isSystem): нельзя удалить, сменить код; у superadmin нельзя менять права.
 */
@ApiTags('admin-dictionaries')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard)
@Controller('admin/dictionaries')
export class AdminDictionariesController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private def(name: string): DictionaryDef {
    const d = DICTIONARIES.find((x) => x.name === name);
    if (!d) throw new NotFoundException({ code: 'dict.not_found', message: 'Справочник не найден' });
    return d;
  }
  private delegate(d: DictionaryDef): any {
    return (this.prisma as any)[d.model];
  }
  private canEdit(a: AdminPrincipal, d: DictionaryDef) {
    // v0.2.0 ИЗМЕНЕНО: + проверка права dict.<имя>.edit (раньше — только роли из d.roles)
    if (!(a.roles.includes('superadmin') || d.roles.some((r) => a.roles.includes(r)) || hasPerm(a, `dict.${d.name}.edit`))) {
      throw new ForbiddenException({ code: 'auth.role_required', message: `Редактирование доступно ролям: ${d.roles.join(', ')}` });
    }
  }

  /** Приведение значений из формы к типам Prisma; неизвестные поля отбрасываются (mass-assignment защита) */
  private coerce(d: DictionaryDef, body: any, partial: boolean) {
    const out: any = {};
    for (const f of d.fields) {
      if (!(f.name in body)) {
        if (!partial && f.required) throw new BadRequestException({ code: 'dict.required', message: `Поле «${f.label}» обязательно` });
        continue;
      }
      let v = body[f.name];
      if (v === '' || v === undefined) v = null;
      if (v === null) {
        if (f.required) throw new BadRequestException({ code: 'dict.required', message: `Поле «${f.label}» обязательно` });
        out[f.name] = f.type === 'stringArray' ? [] : null;
        continue;
      }
      switch (f.type) {
        case 'number': {
          const n = Number(String(v).replace(',', '.'));
          if (Number.isNaN(n)) throw new BadRequestException({ code: 'dict.number', message: `Поле «${f.label}» должно быть числом` });
          out[f.name] = n;
          break;
        }
        case 'boolean': out[f.name] = v === true || v === 'true'; break;
        case 'stringArray': out[f.name] = Array.isArray(v) ? v.map(String).filter(Boolean) : String(v).split(/[\n,;]/).map((s) => s.trim()).filter(Boolean); break;
        case 'date': out[f.name] = new Date(v); break;
        case 'json':
          try { out[f.name] = typeof v === 'string' ? JSON.parse(v) : v; } catch { throw new BadRequestException({ code: 'dict.json', message: `Поле «${f.label}»: некорректный JSON` }); }
          break;
        default: out[f.name] = String(v);
      }
    }
    return out;
  }

  /** Метаданные всех справочников — веб-админка строит по ним меню, таблицы и формы */
  @Get()
  meta() {
    return DICTIONARIES.map((d) => ({ ...d, model: undefined }));
  }

  @Get(':name')
  async list(@Param('name') name: string, @Query('q') q?: string, @Query('page') page = '1', @Query('pageSize') pageSize = '25') {
    const d = this.def(name);
    const take = Math.min(Number(pageSize) || 25, 200);
    const skip = (Math.max(Number(page) || 1, 1) - 1) * take;
    const where = q ? { OR: d.searchFields.map((f) => ({ [f]: { contains: q, mode: 'insensitive' } })) } : {};
    const [items, total] = await Promise.all([this.delegate(d).findMany({ where, orderBy: d.orderBy, skip, take }), this.delegate(d).count({ where })]);
    return { items, total, page: Number(page), pageSize: take };
  }

  /** Короткий список для выпадающих полей типа relation */
  @Get(':name/options')
  async options(@Param('name') name: string) {
    const d = this.def(name);
    const label = d.fields.find((f) => f.list)?.name ?? d.fields[0].name;
    const rows = await this.delegate(d).findMany({ orderBy: d.orderBy, take: 1000 });
    return rows.map((r: any) => ({ id: r[d.idField ?? 'id'], label: r[label] }));
  }

  @Get(':name/:id')
  async get(@Param('name') name: string, @Param('id') id: string) {
    const d = this.def(name);
    return this.delegate(d).findUniqueOrThrow({ where: { [d.idField ?? 'id']: id } });
  }

  @Post(':name')
  async create(@CurrentAdmin() a: AdminPrincipal, @Param('name') name: string, @Body() body: any) {
    const d = this.def(name);
    this.canEdit(a, d);
    const row = await this.delegate(d).create({ data: this.coerce(d, body, false) });
    await this.audit.admin(a, `dictionary.create`, d.name, String(row[d.idField ?? 'id']), body);
    return row;
  }

  @Patch(':name/:id')
  async update(@CurrentAdmin() a: AdminPrincipal, @Param('name') name: string, @Param('id') id: string, @Body() body: any) {
    const d = this.def(name);
    this.canEdit(a, d);
    const where = { [d.idField ?? 'id']: id };
    const before = await this.delegate(d).findUniqueOrThrow({ where });
    const data = this.coerce(d, body, true);
    // v0.2.0 ДОБАВЛЕНО: защита системных ролей
    if (d.name === 'admin-roles' && before.isSystem) {
      delete data.code;
      delete data.isSystem;
      if (before.code === 'superadmin') delete data.permissions; // права superadmin ('*') менять нельзя
    }
    const row = await this.delegate(d).update({ where, data });
    const diff = Object.fromEntries(Object.keys(data).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(row[k])).map((k) => [k, { from: before[k], to: row[k] }]));
    await this.audit.admin(a, `dictionary.update`, d.name, id, diff);
    return row;
  }

  @Delete(':name/:id')
  async remove(@CurrentAdmin() a: AdminPrincipal, @Param('name') name: string, @Param('id') id: string) {
    const d = this.def(name);
    this.canEdit(a, d);
    // v0.2.0 ДОБАВЛЕНО: системные роли удалять нельзя
    if (d.name === 'admin-roles') {
      const role = await this.delegate(d).findUniqueOrThrow({ where: { id } });
      if (role.isSystem) throw new ForbiddenException({ code: 'role.system', message: 'Системную роль удалить нельзя' });
    }
    await this.delegate(d).delete({ where: { [d.idField ?? 'id']: id } });
    await this.audit.admin(a, `dictionary.delete`, d.name, id);
    return { ok: true };
  }
}
