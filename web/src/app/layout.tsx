import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/Providers';

/**
 * [v0.2.0, этап 3.4d] ДОБАВЛЕНО: фавикон в <head> сайта, кабинета и админки (один корневой layout). Источник — публичный маршрут
 * GET /api/v1/files/branding/web (и /app для иконки apple-touch), который отдаёт иконку, загруженную в админке («Организация»).
 * Пока иконка не загружена, маршрут отвечает 404 и браузер показывает иконку по умолчанию. Браузеры кэшируют фавикон долго —
 * после замены иконки нужен перезаход или очистка кэша. Иконка мобильного приложения (APK) подключается отдельно, при сборке Android.
 */
export const metadata: Metadata = {
  title: 'Help with a pet — уход, здоровье и дрессировка собаки',
  description: 'Персональный помощник владельца собаки: график прививок, питание, дрессировка и отчёты с учётом породы и возраста.',
  icons: { icon: '/api/v1/files/branding/web', apple: '/api/v1/files/branding/app' },
};
export const viewport: Viewport = { themeColor: '#C8643B', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
