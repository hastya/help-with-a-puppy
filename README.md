# Help with a pet

Сервис для владельцев собак: календарь здоровья (прививки, обработки, лекарства), вес относительно нормы породы,
питание (расчёт порций по справочнику 608 кормов), план дрессировки с рекомендациями специалистов, SOS (симптомы,
стоп-лист продуктов, клиники 24/7) и отчётность. Реализация по ТЗ «To-Be Help with a pet v4».

| Компонент | Технологии | Папка |
|---|---|---|
| Мобильное приложение Android (RuStore) | Kotlin 2.0, Jetpack Compose, Material 3, Retrofit, WorkManager, EncryptedSharedPreferences | [`android/`](android) |
| API и фоновые задачи | Node.js 22, NestJS 11, Prisma 6, PostgreSQL 16, Redis 7 + BullMQ | [`backend/`](backend) |
| Веб-кабинет пользователя и админка | Next.js 15, React 19, MUI 6, TanStack Query, Recharts | [`web/`](web) |
| Инфраструктура | Docker Compose (локально и prod), Nginx, PgBouncer, скрипты бэкапа и деплоя | [`infra/`](infra) |
| Справочники заказчика | Excel/CSV → JSON для seed (`tools/convert_dictionaries.py`) | [`data/source/`](data/source), [`backend/prisma/seed-data/`](backend/prisma/seed-data) |

## Документация

- [Запуск на локальном ПК и установка на телефон](docs/LOCAL_SETUP.md) — сервер в Docker, APK, вход пользователя и администратора (2FA).
- [Полная инструкция по тестированию](docs/TEST_PLAN.md) — автопроверки и ручные сценарии с ожидаемым результатом.
- [Перенос на облачный сервер](docs/SERVER_DEPLOYMENT.md) — подготовка сервера, установка, секреты, TLS, бэкапы, мониторинг, обновления.
- [Публикация в RuStore](docs/RUSTORE_PUBLISHING.md) — ключ подписи, сборка AAB/APK, карточка приложения, push.
- [Состав MVP и дорожная карта](docs/SCOPE.md) — что реализовано и что запланировано.

## Быстрый старт (локальный ПК)

```bash
cd infra
docker compose up -d --build
# Веб: http://localhost:3000   Админка: http://localhost:3000/admin   API: http://localhost:3001/api/docs   Почта: http://localhost:8025
```

Тестовые доступы (только для локального стенда):

| Роль | Логин | Пароль / код |
|---|---|---|
| Пользователь (демо, с питомцем) | `demo@helpwithapet.ru` | код `111111` |
| Суперадминистратор | `admin@helpwithapet.local` | `Admin12345!` + 2FA (QR при первом входе) |
| Менеджер | `manager@helpwithapet.local` | `Manager12345!` + 2FA |

APK для теста: `android/app/build/outputs/apk/rustore/debug/app-rustore-debug.apk` (сборка: `cd android && ./gradlew assembleRustoreDebug`),
также собирается в GitHub Actions (артефакт `help-with-a-pet-debug-apk`).

Старый прототип (Express + SQLite + Capacitor) перенесён в [`legacy/`](legacy) для справки.
