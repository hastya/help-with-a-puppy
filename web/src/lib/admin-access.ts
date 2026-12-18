/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.1):
 * Единая карта разделов админки и ролей сотрудников. По ней строится меню (admin/(panel)/layout.tsx) и проверяется
 * прямой заход по URL: раздел, недоступный роли, показывает «Нет доступа». Это только удобство интерфейса —
 * настоящую защиту обеспечивает бэкенд (guards в /api/v1/admin/*), поэтому при изменении прав правьте обе стороны.
 * Роли: superadmin (видит всё), manager, content, veterinarian, support, analyst. Пустой список roles = доступно любому сотруднику.
 * Справочники (dictionaries) доступны всем сотрудникам: набор и права на правку ограничивает бэкенд (/admin/dictionaries).
 *
 * [3.3b] ДОБАВЛЕН раздел calc («Расчёт веса», /admin/calc/weight): читают veterinarian, manager, support, analyst (как GET /admin/calc/weight),
 * правят veterinarian и manager (PUT/POST — право calc.edit, проверяет бэкенд).
 *
 * [3.3c-2] ДОБАВЛЕНО: доступ по правам (perms из /admin/auth/me — объединение прав всех ролей сотрудника, включая роли, созданные в админке).
 * Раздел виден, если подходит роль ИЛИ право из поля perms маршрута. Права сравниваются функцией hasPerm: «*» — всё, «раздел.*» — всё в разделе.
 * Права указаны только у разделов, где бэкенд проверяет @Perm (users, pets, calc); остальные разделы пока открываются только по ролям
 * (support, campaigns, analytics, audit, team) — там на бэкенде стоит только @Roles.
 *
 * [4.2] ДОБАВЛЕН раздел legal («Соглашения», /admin/legal): читают manager, support, analyst или право legal.read; правят manager или право legal.edit
 * (как в admin-legal.controller.ts; superadmin видит всё).
 */
export type AdminRouteId = 'dashboard' | 'analytics' | 'users' | 'pets' | 'support' | 'campaigns' | 'dictionaries' | 'calc' | 'legal' | 'team' | 'audit' | 'profile';

export interface AdminRoute { id: AdminRouteId; href: string; label: string; group: string; roles: string[]; perms?: string[] }

export const ADMIN_ROUTES: AdminRoute[] = [
  { id: 'dashboard', href: '/admin', label: 'Дашборд', group: 'Обзор', roles: [] },
  { id: 'analytics', href: '/admin/analytics', label: 'Статистика и аналитика', group: 'Обзор', roles: ['analyst', 'manager'] },
  { id: 'users', href: '/admin/users', label: 'Пользователи', group: 'Пользователи', roles: ['manager', 'support', 'analyst'], perms: ['users.read'] },
  { id: 'pets', href: '/admin/pets', label: 'Питомцы', group: 'Пользователи', roles: ['manager', 'support', 'veterinarian', 'analyst'], perms: ['pets.read'] },
  { id: 'support', href: '/admin/support', label: 'Обращения', group: 'Пользователи', roles: ['support', 'manager'] },
  { id: 'campaigns', href: '/admin/campaigns', label: 'Push-рассылки', group: 'Уведомления', roles: ['manager', 'content', 'analyst'] },
  { id: 'dictionaries', href: '/admin/dictionaries', label: 'Справочники', group: 'Справочники', roles: [] },
  { id: 'calc', href: '/admin/calc/weight', label: 'Расчёт веса', group: 'Расчёты', roles: ['veterinarian', 'manager', 'support', 'analyst'], perms: ['calc.read', 'calc.edit'] },
  { id: 'legal', href: '/admin/legal', label: 'Соглашения', group: 'Система', roles: ['manager', 'support', 'analyst'], perms: ['legal.read', 'legal.edit'] },
  { id: 'team', href: '/admin/team', label: 'Команда и роли', group: 'Система', roles: ['superadmin'] },
  { id: 'audit', href: '/admin/audit', label: 'Журнал аудита', group: 'Система', roles: ['manager'] },
  { id: 'profile', href: '/admin/profile', label: 'Мой профиль', group: 'Система', roles: [] },
];

export const isSuperadmin = (roles: string[]) => roles.includes('superadmin');

/** Есть ли право need среди perms: «*» — всё, «раздел.*» — всё в разделе (например, dict.* покрывает dict.regions.edit) */
export function hasPerm(perms: string[], need: string): boolean {
  return perms.some((p) => p === '*' || p === need || (p.endsWith('.*') && need.startsWith(p.slice(0, -1))));
}

export const canSee = (r: AdminRoute, roles: string[], perms: string[] = []) =>
  r.roles.length === 0 || isSuperadmin(roles) || r.roles.some((x) => roles.includes(x)) || !!r.perms?.some((p) => hasPerm(perms, p));

/** Можно ли открыть страницу pathname с данными ролями и правами. Незнакомые пути не блокируются (их защищает бэкенд). */
export function canOpen(pathname: string, roles: string[], perms: string[] = []): boolean {
  const match = ADMIN_ROUTES
    .filter((r) => (r.href === '/admin' ? pathname === '/admin' : pathname === r.href || pathname.startsWith(`${r.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match ? canSee(match, roles, perms) : true;
}
