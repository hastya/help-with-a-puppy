'use client';
import { Button, Stack } from '@mui/material';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { ReactNode } from 'react';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b): панель переходов над страницами питомца. Старая карточка (pets/[id]/page.tsx) не менялась —
 * новые возможности вынесены в отдельные страницы внутри этого маршрута, а этот layout добавляет им навигацию:
 *  - training-sessions — журнал занятий: файлы (фото/видео) и отмена занятия;
 *  - training-plan — свои навыки и план питомца;
 *  - nutrition-plan — ручной план питания и журнал кормлений;
 *  - gallery — галерея питомца (этап 3.4b-2).
 * Когда будет удобно править page.tsx, эти страницы можно перенести вкладками «Питание» и «Дрессировка».
 */
export default function PetLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const path = usePathname();
  const base = `/pets/${id}`;
  const items: [string, string][] = [
    [base, 'Карточка питомца'],
    [`${base}/gallery`, 'Галерея'],
    [`${base}/training-sessions`, 'Журнал занятий'],
    [`${base}/training-plan`, 'Навыки и план'],
    [`${base}/nutrition-plan`, 'План питания и кормления'],
  ];
  return (
    <>
      <Stack direction="row" sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
        {items.map(([href, label]) => <Button key={href} component={Link} href={href} size="small" variant={path === href ? 'contained' : 'outlined'}>{label}</Button>)}
      </Stack>
      {children}
    </>
  );
}
