'use client';
import DashboardIcon from '@mui/icons-material/DashboardOutlined';
import PeopleIcon from '@mui/icons-material/PeopleOutlined';
import PetsIcon from '@mui/icons-material/PetsOutlined';
import CampaignIcon from '@mui/icons-material/CampaignOutlined';
import InsightsIcon from '@mui/icons-material/InsightsOutlined';
import BadgeIcon from '@mui/icons-material/BadgeOutlined';
import HistoryIcon from '@mui/icons-material/HistoryOutlined';
import SupportIcon from '@mui/icons-material/SupportAgentOutlined';
import ListAltIcon from '@mui/icons-material/ListAltOutlined';
import AccountIcon from '@mui/icons-material/ManageAccountsOutlined';
import CalculateIcon from '@mui/icons-material/CalculateOutlined';
import GavelIcon from '@mui/icons-material/GavelOutlined';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { NavItem, Shell } from '@/components/Shell';
import { Empty, Loading } from '@/components/ui';
import { ADMIN_ROUTES, AdminRouteId, canOpen, canSee } from '@/lib/admin-access';
import { api, tokens } from '@/lib/api';

const ICONS: Record<AdminRouteId, ReactNode> = {
  dashboard: <DashboardIcon />, analytics: <InsightsIcon />, users: <PeopleIcon />, pets: <PetsIcon />, support: <SupportIcon />,
  campaigns: <CampaignIcon />, dictionaries: <ListAltIcon />, calc: <CalculateIcon />, legal: <GavelIcon />, team: <BadgeIcon />, audit: <HistoryIcon />, profile: <AccountIcon />,
};

/**
 * Каркас админ-панели (admin.helpwithapet.ru). Меню строится по ролям сотрудника;
 * справочники подгружаются из /admin/dictionaries (метаданные бэкенда).
 * В prod доступ дополнительно ограничивается IP-allowlist на Nginx (ТЗ §3.2).
 *
 * [v0.2.0] ДЛЯ РАЗРАБОТЧИКА — что изменено в этом файле (этапы 3.1, 3.3b, 3.3c-2 и 4.2):
 *  - (3.1) Список разделов и ролей вынесен в lib/admin-access.ts (ADMIN_ROUTES); меню строится из него, порядок разделов прежний.
 *  - (3.1) ДОБАВЛЕНО: защита прямого захода по URL. Если роль не видит раздел, вместо страницы показывается «Нет доступа».
 *    Это удобство интерфейса, настоящие права проверяет бэкенд.
 *  - (3.3b) ДОБАВЛЕНО: иконка раздела «Расчёт веса» (ICONS.calc).
 *  - (3.3c-2) ИЗМЕНЕНО: меню и защита страниц учитывают права сотрудника (perms из /admin/auth/me), а не только коды ролей — так работают роли, созданные в админке.
 *  - (4.2) ДОБАВЛЕНО: иконка раздела «Соглашения» (ICONS.legal).
 *  - Остальное без изменений.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  useEffect(() => { if (!tokens.get('admin')) router.replace('/admin/login'); else setReady(true); }, [router]);
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me'), enabled: ready });
  const dicts = useQuery({ queryKey: ['dicts-meta'], queryFn: () => api<any[]>('/admin/dictionaries'), enabled: ready });
  if (!ready) return null;
  const roles: string[] = me.data?.roles ?? [];
  const perms: string[] = me.data?.perms ?? [];
  const nav: NavItem[] = ADMIN_ROUTES.flatMap((r): NavItem[] => {
    if (r.id === 'dictionaries') {
      return (dicts.data ?? []).map((d) => ({ href: `/admin/dictionaries/${d.name}`, label: d.title, icon: ICONS.dictionaries, group: `Справочники · ${d.group}` }));
    }
    return canSee(r, roles, perms) ? [{ href: r.href, label: r.label, icon: ICONS[r.id], group: r.group }] : [];
  });
  const allowed = !me.data || canOpen(pathname, roles, perms);
  return (
    <Shell title="Help with a pet · Admin" accent="secondary.main" user={me.data ? `${me.data.fullName} (${roles.join(', ')})` : undefined} onLogout={() => { tokens.set('admin', null); router.replace('/admin/login'); }} nav={nav}>
      {me.isLoading ? <Loading /> : allowed ? children : <Empty title="Нет доступа" text="Ваша роль не позволяет открыть этот раздел. Обратитесь к суперадминистратору." />}
    </Shell>
  );
}
