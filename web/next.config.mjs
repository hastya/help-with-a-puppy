/**
 * Next.js конфигурация веб-кабинета и админки.
 *
 * Запросы браузера к /api/v1/* проксируются на backend (API_INTERNAL_URL), поэтому
 * фронтенд и API работают с одного домена (нет проблем с CORS и cookie).
 *  - локальный ПК: API_INTERNAL_URL=http://localhost:3001
 *  - docker compose: API_INTERNAL_URL=http://api:3001
 *  - prod: Nginx сам маршрутизирует /api/ на api, rewrite остаётся как резерв.
 *
 * [v0.2.0, этап 3.4b] ДОБАВЛЕНО: redirects() — старые адреса разделов питомца перенаправляются на вкладки карточки
 * (/pets/:id/gallery → /pets/:id?tab=gallery и т. д.). Редирект временный (307), чтобы браузеры не запоминали его навсегда.
 * redirects также вычисляются при `next build`.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ВНИМАНИЕ: rewrites вычисляются при `next build` — в Docker API_INTERNAL_URL передаётся как build-arg.
const api = process.env.API_INTERNAL_URL ?? 'http://localhost:3001';

/** @type {import('next').NextConfig} */
export default {
  output: 'standalone',
  // Корень трассировки = папка web (иначе Next может взять родительский каталог и вложить server.js глубже)
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }];
  },
  async redirects() {
    return [
      { source: '/pets/:id/gallery', destination: '/pets/:id?tab=gallery', permanent: false },
      { source: '/pets/:id/training-sessions', destination: '/pets/:id?tab=sessions', permanent: false },
      { source: '/pets/:id/training-plan', destination: '/pets/:id?tab=skills', permanent: false },
      { source: '/pets/:id/nutrition-plan', destination: '/pets/:id?tab=feeding', permanent: false },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }] }];
  },
};
