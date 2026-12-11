import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { env } from '../config/env';

/**
 * Авторизация API.
 *  - Пользователи мобильного приложения и кабинета: Bearer access JWT (typ=user, TTL 15 мин).
 *  - Сотрудники админки: Bearer access JWT (typ=admin, roles[]) — выдаётся только после пароля + TOTP.
 *  - Принцип deny-by-default (ТЗ §6.1): каждый контроллер обязан явно указать guard.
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
}

/** Матрица ролей админки. superadmin имеет все права. */
export const ADMIN_ROLES = ['superadmin', 'manager', 'content', 'veterinarian', 'support', 'analyst'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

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
/** Ограничение доступа к методу админки по ролям. Пример: @Roles('manager','content') */
export const Roles = (...roles: AdminRole[]) => SetMetadata(ROLES_KEY, roles);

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
    const need = this.reflector.getAllAndOverride<AdminRole[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!need?.length || p.roles.includes('superadmin') || need.some((r) => p.roles.includes(r))) return true;
    throw new ForbiddenException({ code: 'auth.role_required', message: `Требуется роль: ${need.join(', ')}` });
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): UserPrincipal => ctx.switchToHttp().getRequest().user);
export const CurrentAdmin = createParamDecorator((_: unknown, ctx: ExecutionContext): AdminPrincipal => ctx.switchToHttp().getRequest().admin);
export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest();
  return (req.headers['x-forwarded-for']?.split(',')[0] ?? req.socket?.remoteAddress ?? '').trim();
});
