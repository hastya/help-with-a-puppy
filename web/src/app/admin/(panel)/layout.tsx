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
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { NavItem, Shell } from '@/components/Shell';
import { api, tokens } from '@/lib/api';

/**
 * Каркас админ-панели (admin.helpwithapet.ru). Меню строится по ролям сотрудника;
 * справочники подгружаются из /admin/dictionaries (метаданные бэкенда).
 * В prod доступ дополнительно ограничивается IP-allowlist на Nginx (ТЗ §3.2).
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => { if (!tokens.get('admin')) router.replace('/admin/login'); else setReady(true); }, [router]);
  const me = useQuery({ queryKey: ['admin-me'], queryFn: () => api('/admin/auth/me'), enabled: ready });
  const dicts = useQuery({ queryKey: ['dicts-meta'], queryFn: () => api<any[]>('/admin/dictionaries'), enabled: ready });
  if (!ready) return null;
  const roles: string[] = me.data?.roles ?? [];
  const has = (...r: string[]) => roles.includes('superadmin') || r.some((x) => roles.includes(x));
  const nav: NavItem[] = [
    { href: '/admin', label: 'Дашборд', icon: <DashboardIcon />, group: 'Обзор' },
    ...(has('analyst', 'manager') ? [{ href: '/admin/analytics', label: 'Статистика и аналитика', icon: <InsightsIcon />, group: 'Обзор' }] : []),
    ...(has('manager', 'support', 'analyst') ? [{ href: '/admin/users', label: 'Пользователи', icon: <PeopleIcon />, group: 'Пользователи' }] : []),
    ...(has('manager', 'support', 'veterinarian', 'analyst') ? [{ href: '/admin/pets', label: 'Питомцы', icon: <PetsIcon />, group: 'Пользователи' }] : []),
    ...(has('support', 'manager') ? [{ href: '/admin/support', label: 'Обращения', icon: <SupportIcon />, group: 'Пользователи' }] : []),
    ...(has('manager', 'content', 'analyst') ? [{ href: '/admin/campaigns', label: 'Push-рассылки', icon: <CampaignIcon />, group: 'Уведомления' }] : []),
    ...(dicts.data ?? []).map((d) => ({ href: `/admin/dictionaries/${d.name}`, label: d.title, icon: <ListAltIcon />, group: `Справочники · ${d.group}` })),
    ...(has('superadmin') ? [{ href: '/admin/team', label: 'Команда и роли', icon: <BadgeIcon />, group: 'Система' }] : []),
    ...(has('manager') ? [{ href: '/admin/audit', label: 'Журнал аудита', icon: <HistoryIcon />, group: 'Система' }] : []),
    { href: '/admin/profile', label: 'Мой профиль', icon: <AccountIcon />, group: 'Система' },
  ];
  return (
    <Shell title="Help with a pet · Admin" accent="secondary.main" user={me.data ? `${me.data.fullName} (${roles.join(', ')})` : undefined} onLogout={() => { tokens.set('admin', null); router.replace('/admin/login'); }} nav={nav}>
      {children}
    </Shell>
  );
}
