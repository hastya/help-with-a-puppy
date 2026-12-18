import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { env } from '../config/env';

/**
 * Авторизация API.
 *  - Пользователи мобильного приложения и кабинета: Bearer access JWT (typ=user, TTL 15 мин).
 *  - Сотрудники админки: Bearer access JWT (typ=admin, roles[]) — выдаётся только после пароля + TOTP.
 *  - Принцип deny-by-default (ТЗ §6.1): каждый контроллер обязан явно указать guard.
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле:
 *  - ДОБАВЛЕНО: AdminPrincipal.perms — список прав, собранный из таблицы AdminRole по кодам ролей сотрудника (при входе).
 *    Изменение прав роли применяется при следующем входе сотрудника (по истечении access-токена).
 *  - ДОБАВЛЕНО: hasPerm() и декоратор @Perm('pets.edit') — проверка прав. Поддерживаются маски: '*' (всё), 'pets.*'.
 *  - ИЗМЕНЕНО: @Roles() принимает любые строки (раньше — только значения ADMIN_ROLES), т.к. роли теперь создаются в админке.
 *  - ИЗМЕНЕНО: AdminAuthGuard пропускает обладателя права '*' так же, как superadmin.
 *  - СОХРАНЕНО: ADMIN_ROLES (системные роли) и прежняя логика @Roles() — старые контроллеры работают без правок.
 */

export interface UserPrincipal {
  sub: string;
  typ: 'user';
  sid?: string;
}
export interface AdminPrincipal {
  sub: string;
  typ: 'admin';
  roles: string[];
  email: string;
  perms?: string[]; // v0.2.0 ДОБАВЛЕНО
}

/** Системные роли админки (создаются сидом, см. миграцию 20261218000100). superadmin имеет все права. */
export const ADMIN_ROLES = ['superadmin', 'manager', 'content', 'veterinarian', 'support', 'analyst'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/**
 * v0.2.0 ДОБАВЛЕНО: проверка права. Права вида 'раздел.действие' (pets.edit, users.read, dict.regions.edit).
 * Маски: '*' — всё; 'pets.*' — всё в разделе pets (включая pets.read, pets.edit).
 */
export function hasPerm(p: { roles?: string[]; perms?: string[] }, need: string): boolean {
  if (p.roles?.includes('superadmin')) return true;
  const perms = p.perms ?? [];
  if (perms.includes('*')) return true;
  return perms.some((x) => x === need || (x.endsWith('.*') && (need === x.slice(0, -2) || need.startsWith(x.slice(0, -1)))));
}

export const jwtModuleOptions = () =>
  env.jwtPrivateKey && env.jwtPublicKey
    ? { privateKey: env.jwtPrivateKey, publicKey: env.jwtPublicKey, signOptions: { algorithm: 'RS256' as const } }
    : { secret: env.jwtSecret, signOptions: { algorithm: 'HS256' as const } };

function bearer(ctx: ExecutionContext): string {
  const req = ctx.switchToHttp().getRequest();
  const h: string | undefined = req.headers['authorization'];
  if (!h?.startsWith('Bearer ')) throw new UnauthorizedException({ code: 'auth.missing_token', message: 'Требуется авторизация' });
  return h.slice(7);
}

@Injectable()
export class UserAuthGuard implements CanActivate {
  constructor(private jwt: JwtService) {}
  canActivate(ctx: ExecutionContext) {
    const token = bearer(ctx);
    try {
      const p = this.jwt.verify(token) as UserPrincipal;
      if (p.typ !== 'user') throw new Error('wrong type');
      ctx.switchToHttp().getRequest().user = p;
      return true;
    } catch {
      throw new UnauthorizedException({ code: 'auth.invalid_token', message: 'Сессия истекла' });
    }
  }
}

export const ROLES_KEY = 'admin_roles';
/** Ограничение доступа к методу админки по ролям. Пример: @Roles('manager','content'). v0.2.0 ИЗМЕНЕНО: принимает любые коды ролей. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

/** v0.2.0 ДОБАВЛЕНО: ограничение по праву (достаточно любого из перечисленных). Пример: @Perm('pets.edit') */
export const PERMS_KEY = 'admin_perms';
export const Perm = (...perms: string[]) => SetMetadata(PERMS_KEY, perms);

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    const token = bearer(ctx);
    let p: AdminPrincipal;
    try {
      p = this.jwt.verify(token) as AdminPrincipal;
    } catch {
      throw new UnauthorizedException({ code: 'auth.invalid_token', message: 'Сессия истекла' });
    }
    if (p.typ !== 'admin') throw new ForbiddenException({ code: 'auth.forbidden', message: 'Нет доступа' });
    ctx.switchToHttp().getRequest().admin = p;
    const need = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    // v0.2.0 ИЗМЕНЕНО: право '*' приравнено к superadmin
    const rolesOk = !need?.length || p.roles.includes('superadmin') || (p.perms ?? []).includes('*') || need.some((r) => p.roles.includes(r));
    if (!rolesOk) throw new ForbiddenException({ code: 'auth.role_required', message: `Требуется роль: ${need.join(', ')}` });
    // v0.2.0 ДОБАВЛЕНО: проверка @Perm()
    const needPerms = this.reflector.getAllAndOverride<string[]>(PERMS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (needPerms?.length && !needPerms.some((x) => hasPerm(p, x))) throw new ForbiddenException({ code: 'auth.perm_required', message: `Недостаточно прав: ${needPerms.join(', ')}` });
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): UserPrincipal => ctx.switchToHttp().getRequest().user);
export const CurrentAdmin = createParamDecorator((_: unknown, ctx: ExecutionContext): AdminPrincipal => ctx.switchToHttp().getRequest().admin);
export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest();
  return (req.headers['x-forwarded-for']?.split(',')[0] ?? req.socket?.remoteAddress ?? '').trim();
});
