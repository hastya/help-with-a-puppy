/**
 * Централизованная конфигурация из переменных окружения.
 *
 * ДЛЯ РАЗРАБОТЧИКА:
 *  - Локально значения берутся из backend/.env (шаблон — backend/.env.example).
 *  - На сервере — из /opt/hwp/config/api.env или секрет-хранилища (Yandex Lockbox / Vault),
 *    см. docs/SERVER_DEPLOYMENT.md. Секреты НИКОГДА не коммитятся в git.
 *  - При APP_ENV=production приложение отказывается стартовать с dev-секретами.
 */
const bool = (v: string | undefined, def = false) => (v === undefined ? def : ['1', 'true', 'yes'].includes(v.toLowerCase()));

export const env = {
  appEnv: process.env.APP_ENV ?? 'development', // development | stage | production
  port: Number(process.env.PORT ?? 3001),
  publicApiUrl: process.env.PUBLIC_API_URL ?? 'http://localhost:3001',
  webUrl: process.env.WEB_URL ?? 'http://localhost:3000',
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim()),

  // JWT (ТЗ §2.1.7). В prod рекомендуется RS256 (JWT_PRIVATE_KEY/JWT_PUBLIC_KEY в PEM);
  // если ключи не заданы — используется HS256 с JWT_SECRET (допустимо только для dev/stage).
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-jwt-secret-change-me',
  jwtPrivateKey: process.env.JWT_PRIVATE_KEY?.replace(/\\n/g, '\n'),
  jwtPublicKey: process.env.JWT_PUBLIC_KEY?.replace(/\\n/g, '\n'),
  accessTtlSec: Number(process.env.ACCESS_TTL_SEC ?? 900), // 15 минут
  refreshTtlDays: Number(process.env.REFRESH_TTL_DAYS ?? 30),
  adminAccessTtlSec: Number(process.env.ADMIN_ACCESS_TTL_SEC ?? 8 * 3600),

  // Шифрование ПДн (AES-256-GCM) и HMAC-pepper для поиска/хранения OTP. 32 байта в base64.
  // Генерация: openssl rand -base64 32
  piiEncKey: process.env.PII_ENC_KEY ?? 'ZGV2LW9ubHktcGlpLWtleS0zMi1ieXRlcy1sb25nISE=',
  hmacPepper: process.env.HMAC_PEPPER ?? 'dev-only-pepper-change-me',

  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  // Запуск воркера очередей в том же процессе, что и API (удобно в dev). В prod — отдельный контейнер worker.
  workerInProcess: bool(process.env.WORKER_IN_PROCESS, true),
  // Планировщики (cron) должны работать ровно в ОДНОМ процессе. При нескольких репликах API
  // в prod выставить CRON_ENABLED=false для api и true для worker.
  cronEnabled: bool(process.env.CRON_ENABLED, true),

  // Почта (OTP). В dev — Mailpit (SMTP localhost:1025, веб-интерфейс http://localhost:8025).
  smtpHost: process.env.SMTP_HOST ?? 'localhost',
  smtpPort: Number(process.env.SMTP_PORT ?? 1025),
  smtpSecure: bool(process.env.SMTP_SECURE, false),
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  mailFrom: process.env.MAIL_FROM ?? 'Help with a pet <no-reply@helpwithapet.ru>',

  // Тестовый аккаунт для модераторов RuStore / QA: вход по фиксированному коду без письма.
  // В prod оставить пустым или задать отдельный демо-аккаунт без реальных данных.
  reviewEmail: process.env.REVIEW_ACCOUNT_EMAIL?.toLowerCase().trim(),
  reviewOtp: process.env.REVIEW_ACCOUNT_OTP,

  // Push: RuStore (https://www.rustore.ru/help/sdk/push-notifications/send-push-notifications)
  rustoreProjectId: process.env.RUSTORE_PUSH_PROJECT_ID,
  rustoreServiceToken: process.env.RUSTORE_PUSH_SERVICE_TOKEN,

  // Хранилище файлов: local (каталог UPLOAD_DIR) | s3 (Yandex Object Storage)
  storageDriver: process.env.STORAGE_DRIVER ?? 'local',
  uploadDir: process.env.UPLOAD_DIR ?? './uploads',

  // Первичный администратор, создаётся seed-скриптом, если в БД нет ни одного сотрудника
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL ?? 'admin@helpwithapet.local',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD ?? 'Admin12345!',
  // Разрешает вход в админку без TOTP (только для локальной разработки!)
  adminTotpRequired: bool(process.env.ADMIN_TOTP_REQUIRED, true),
};

export function assertProductionSecrets() {
  if (env.appEnv !== 'production') return;
  const bad: string[] = [];
  if (env.jwtSecret.startsWith('dev-only') && !env.jwtPrivateKey) bad.push('JWT_SECRET / JWT_PRIVATE_KEY');
  if (env.piiEncKey.startsWith('ZGV2LW9ubHk')) bad.push('PII_ENC_KEY');
  if (env.hmacPepper.startsWith('dev-only')) bad.push('HMAC_PEPPER');
  if (!env.adminTotpRequired) bad.push('ADMIN_TOTP_REQUIRED must be true');
  if (bad.length) throw new Error(`Небезопасная конфигурация для production: ${bad.join(', ')}`);
}
