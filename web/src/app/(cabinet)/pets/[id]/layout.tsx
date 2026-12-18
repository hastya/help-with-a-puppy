import { ReactNode } from 'react';

/**
 * v0.2.0 ИЗМЕНЁН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4b): разделы питомца (галерея, журнал занятий, навыки и план, кормления) теперь вкладки
 * карточки в pets/[id]/page.tsx, поэтому отдельная полоса навигации здесь больше не нужна. Файл оставлен как простая обёртка:
 * если понадобится общая шапка или обработка для всех страниц питомца, её удобно добавить здесь.
 * Старые адреса /pets/:id/gallery, /training-sessions, /training-plan, /nutrition-plan перенаправляются на /pets/:id?tab=… в next.config.mjs.
 */
export default function PetLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
