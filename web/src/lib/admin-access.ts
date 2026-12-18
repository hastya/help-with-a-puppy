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
 */
export type AdminRouteId = 'dashboard' | 'analytics' | 'users' | 'pets' | 'support' | 'campaigns' | 'dictionaries' | 'calc' | 'team' | 'audit' | 'profile';

export interface AdminRoute { id: AdminRouteId; href: string; label: string; group: string; roles: string[] }

export const ADMIN_ROUTES: AdminRoute[] = [
  { id: 'dashboard', href: '/admin', label: 'Дашборд', group: 'Обзор', roles: [] },
  { id: 'analytics', href: '/admin/analytics', label: 'Статистика и аналитика', group: 'Обзор', roles: ['analyst', 'manager'] },
  { id: 'users', href: '/admin/users', label: 'Пользователи', group: 'Пользователи', roles: ['manager', 'support', 'analyst'] },
  { id: 'pets', href: '/admin/pets', label: 'Питомцы', group: 'Пользователи', roles: ['manager', 'support', 'veterinarian', 'analyst'] },
  { id: 'support', href: '/admin/support', label: 'Обращения', group: 'Пользователи', roles: ['support', 'manager'] },
  { id: 'campaigns', href: '/admin/campaigns', label: 'Push-рассылки', group: 'Уведомления', roles: ['manager', 'content', 'analyst'] },
  { id: 'dictionaries', href: '/admin/dictionaries', label: 'Справочники', group: 'Справочники', roles: [] },
  { id: 'calc', href: '/admin/calc/weight', label: 'Расчёт веса', group: 'Расчёты', roles: ['veterinarian', 'manager', 'support', 'analyst'] },
  { id: 'team', href: '/admin/team', label: 'Команда и роли', group: 'Система', roles: ['superadmin'] },
  { id: 'audit', href: '/admin/audit', label: 'Журнал аудита', group: 'Система', roles: ['manager'] },
  { id: 'profile', href: '/admin/profile', label: 'Мой профиль', group: 'Система', roles: [] },
];

export const isSuperadmin = (roles: string[]) => roles.includes('superadmin');

export const canSee = (r: AdminRoute, roles: string[]) => r.roles.length === 0 || isSuperadmin(roles) || r.roles.some((x) => roles.includes(x));

/** Можно ли открыть страницу pathname с данными ролями. Незнакомые пути не блокируются (их защищает бэкенд). */
export function canOpen(pathname: string, roles: string[]): boolean {
  const match = ADMIN_ROUTES
    .filter((r) => (r.href === '/admin' ? pathname === '/admin' : pathname === r.href || pathname.startsWith(`${r.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match ? canSee(match, roles) : true;
}
