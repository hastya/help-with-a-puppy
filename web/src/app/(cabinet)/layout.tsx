'use client';
import HomeIcon from '@mui/icons-material/HomeOutlined';
import PetsIcon from '@mui/icons-material/PetsOutlined';
import PaymentsIcon from '@mui/icons-material/PaymentsOutlined';
import NotificationsIcon from '@mui/icons-material/NotificationsOutlined';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import LocalHospitalIcon from '@mui/icons-material/LocalHospitalOutlined';
import SupportAgentIcon from '@mui/icons-material/SupportAgentOutlined';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { LegalGate } from '@/components/LegalGate';
import { Shell } from '@/components/Shell';
import { api, tokens } from '@/lib/api';

/**
 * Личный кабинет пользователя (my.helpwithapet.ru). Требует входа; без онбординга — редирект на /onboarding.
 * [v0.2.0, этап 3.4c-1] ДОБАВЛЕНО: пункт меню «Поддержка» (страница support/page.tsx).
 * [v0.2.0, этап 4.2] ДОБАВЛЕНО: обёртка LegalGate — повторное подтверждение новых версий соглашений. Остальное без изменений.
 */
export default function CabinetLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => { if (!tokens.get('user')) router.replace('/login'); else setReady(true); }, [router]);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api('/me'), enabled: ready });
  const inbox = useQuery({ queryKey: ['inbox'], queryFn: () => api('/me/notifications?limit=1'), enabled: ready, refetchInterval: 60_000 });
  useEffect(() => { if (me.data && !me.data.onboardingCompleted) router.replace('/onboarding'); }, [me.data, router]);
  if (!ready) return null;
  const logout = async () => {
    const t = tokens.get('user');
    if (t?.refreshToken) await api('/auth/logout', { body: { refreshToken: t.refreshToken }, realm: 'none' }).catch(() => undefined);
    tokens.set('user', null);
    router.replace('/login');
  };
  return (
    <Shell title="🐶 Help with a pet" user={me.data?.displayName ?? me.data?.email} onLogout={logout} nav={[
      { href: '/dashboard', label: 'Сегодня', icon: <HomeIcon /> },
      { href: '/pets', label: 'Питомцы', icon: <PetsIcon /> },
      { href: '/sos', label: 'SOS и симптомы', icon: <LocalHospitalIcon /> },
      { href: '/expenses', label: 'Расходы', icon: <PaymentsIcon /> },
      { href: '/notifications', label: 'Уведомления', icon: <NotificationsIcon />, badge: inbox.data?.unread },
      { href: '/support', label: 'Поддержка', icon: <SupportAgentIcon /> },
      { href: '/settings', label: 'Настройки', icon: <SettingsIcon /> },
    ]}>
      <LegalGate onLogout={logout}>{children}</LegalGate>
    </Shell>
  );
}
