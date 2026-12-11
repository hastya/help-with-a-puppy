import type { Metadata, Viewport } from 'next';
import { Providers } from '@/components/Providers';

export const metadata: Metadata = {
  title: 'Help with a pet — уход, здоровье и дрессировка собаки',
  description: 'Персональный помощник владельца собаки: график прививок, питание, дрессировка и отчёты с учётом породы и возраста.',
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
