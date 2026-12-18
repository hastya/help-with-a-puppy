# Help with a pet — перенос с локального ПК на облачный сервер

Инструкция для системного администратора / DevOps. Описывает установку всего необходимого на чистый сервер,
перенос данных с ПК разработки, настройку домена, TLS, бэкапов, мониторинга и процесс обновлений.
Соответствует ТЗ v4, раздел 3.5 (инфраструктура) и 5 (152-ФЗ). Версия приложения: 0.2.0 (ветка `main`).

Локальный запуск для тестов — `docs/LOCAL_SETUP.md`, сценарии проверки — `docs/TEST_PLAN.md`.

Содержание:
1. Архитектура и выбор сервера
2. Подготовка домена и DNS
3. Базовая настройка сервера (пользователь, SSH, firewall, fail2ban, обновления)
4. Установка Docker и утилит
5. Структура каталогов и получение кода
6. Секреты и конфигурация
7. TLS-сертификаты
8. Первый запуск
9. Перенос данных с локального ПК
10. Проверка после запуска
11. Мобильное приложение: переключение на боевой сервер
12. Бэкапы и восстановление
13. Мониторинг и логи
14. Обновление версии и откат
15. Масштабирование и дальнейшие шаги
16. Чек-лист безопасности перед запуском
17. Обновление до версии 0.2.0

---

## Пошаговый план

Выполняйте шаги по порядку. Каждый шаг ссылается на раздел с командами. На всё уходит 3–5 часов, не считая ожидания DNS.

| Шаг | Что сделать | Раздел | Результат проверки |
|---|---|---|---|
| 1 | Заказать сервер в РФ: Ubuntu 24.04, 2–4 vCPU, 4–8 ГБ ОЗУ, 40–80 ГБ SSD, публичный IPv4; заключить договор поручения обработки ПДн | 1 | есть IP и SSH-доступ |
| 2 | Создать A-записи `api`, `my`, `admin`; настроить SPF, DKIM, DMARC у почтового сервиса | 2 | `dig +short api.ВАШ-ДОМЕН.ru` возвращает IP сервера |
| 3 | Обновить систему, создать пользователя `deploy`, закрыть SSH-пароли и root, включить ufw и fail2ban, добавить swap | 3 | вход `ssh deploy@<IP>` по ключу, `sudo ufw status` — 22, 80, 443 |
| 4 | Установить Docker, Compose, certbot, rclone | 4 | `docker compose version` |
| 5 | Создать каталоги `/opt/hwp`, скачать код ветки `main` | 5 | `git -C /opt/hwp/app log -1` |
| 6 | Сгенерировать секреты, заполнить `api.env`, `compose.env`, `admin-allow.conf`, подставить домен в Nginx | 6 | файлы в `/opt/hwp/config`, права 600 |
| 7 | Выпустить TLS-сертификаты, настроить автопродление | 7 | `sudo certbot certificates` |
| 8 | Собрать образы, проверить конфигурацию Nginx, запустить | 8 | `dc ps` — все сервисы `running`/`healthy`, `migrate` — `exited (0)` |
| 9 | (если есть данные на ПК) Перенести БД и файлы | 9, 17.4 | данные видны в админке |
| 10 | Проверить API, кабинет, админку; войти суперадмином, подключить 2FA, сменить пароль | 10 | health `ok`, вход работает |
| 11 | Опубликовать оферту и политику PDF в админке «Соглашения» | 17.3 | `/api/v1/legal/current` отдаёт новую версию |
| 12 | Собрать release-приложение с адресом сервера | 11 | приложение входит на боевой сервер |
| 13 | Настроить бэкапы, копию в S3, провести тестовое восстановление | 12 | файл в `/opt/hwp/backups/daily` и в S3 |
| 14 | Настроить мониторинг и оповещения | 13 | оповещение приходит при остановке API |
| 15 | Пройти чек-лист безопасности | 16 | все пункты отмечены |
| 16 | Прогнать ключевые сценарии `docs/TEST_PLAN.md` на сервере | — | замечаний уровня «критично» нет |

Обновление уже работающего сервера 0.1.0 до 0.2.0 — раздел 17.

---

## 1. Архитектура и выбор сервера

```
Интернет ──443──> Nginx ─┬─ api.<домен>   → API (NestJS)  ─┬─ PgBouncer → PostgreSQL 16
                         ├─ my.<домен>    → Web (Next.js)  │   Redis 7 (очереди BullMQ, кеш)
                         └─ admin.<домен> → Web /admin      └─ Worker (push, cron, напоминания)
                            (только IP из allowlist + 2FA)
```

Все компоненты запускаются в Docker Compose (`infra/prod/docker-compose.prod.yml`). Наружу открыты только порты 80/443 (Nginx) и SSH.
PostgreSQL и Redis находятся во внутренней сети Docker без доступа в интернет.

**Где размещать.** По 152-ФЗ персональные данные граждан РФ хранятся на серверах в России. Подходят Yandex Cloud, VK Cloud,
Selectel, Timeweb Cloud, Cloud.ru. Выбирайте дата-центр в РФ и заключите с провайдером договор (поручение обработки ПДн).

**Конфигурация сервера (старт, до ~10 тыс. пользователей):**

| Параметр | Минимум | Рекомендуется |
|---|---|---|
| ОС | Ubuntu Server 24.04 LTS | Ubuntu Server 24.04 LTS |
| CPU / RAM | 2 vCPU / 4 ГБ | 4 vCPU / 8 ГБ |
| Диск | 40 ГБ SSD | 80 ГБ SSD + отдельный диск под `/opt/hwp/data` |
| Сеть | Публичный IPv4 | Публичный IPv4, защита от DDoS провайдера |
| Объектное хранилище | — | S3-совместимое (Yandex Object Storage / VK Cloud S3) для бэкапов |

При росте нагрузки БД выносится в управляемый PostgreSQL провайдера (Managed PostgreSQL), см. раздел 15.

---

## 2. Подготовка домена и DNS

Пример ниже использует домен `helpwithapet.ru` — замените на свой во всех командах и файлах.

Создайте у регистратора/в DNS провайдера A-записи на публичный IP сервера:

| Имя | Тип | Значение | Назначение |
|---|---|---|---|
| `api` | A | `<IP сервера>` | API для мобильного приложения |
| `my` | A | `<IP сервера>` | Веб-кабинет пользователя |
| `admin` | A | `<IP сервера>` | Админка |

Для почты (письма с кодами входа) настройте у почтового сервиса SPF, DKIM и DMARC-записи — без них письма попадут в спам.
Подойдут Яндекс 360 для бизнеса, Mail.ru для бизнеса, Unisender Go, SendPulse (SMTP).

---

## 3. Базовая настройка сервера

Подключитесь под root (или пользователем по умолчанию провайдера) и выполните:

```bash
# 3.1 Обновления и часовой пояс
apt update && apt -y full-upgrade
timedatectl set-timezone Europe/Moscow
apt -y install unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades

# 3.2 Пользователь для деплоя
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
echo "deploy ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/deploy   # или настройте пароль sudo

# 3.3 SSH: только ключи, без root
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart ssh

# 3.4 Firewall
apt -y install ufw
ufw default deny incoming && ufw default allow outgoing
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp
ufw --force enable

# 3.5 Защита от перебора SSH
apt -y install fail2ban
systemctl enable --now fail2ban

# 3.6 Swap (для серверов с 4 ГБ ОЗУ — сборка образов требует памяти)
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

> Важно: Docker публикует порты в обход ufw. В нашем compose порты публикует только Nginx (80/443), поэтому это безопасно.
> Не добавляйте `ports:` к postgres/redis/api в production-файле.

Дальнейшие команды выполняются от пользователя `deploy` (`ssh deploy@<IP>`).

---

## 4. Установка Docker и утилит

```bash
# Docker Engine + Compose plugin (официальный репозиторий)
sudo apt -y install ca-certificates curl gnupg git
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release; echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update && sudo apt -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker deploy && newgrp docker

# Ротация логов контейнеров
echo '{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }' | sudo tee /etc/docker/daemon.json
sudo systemctl restart docker

# Certbot (TLS) и rclone (копии бэкапов в S3)
sudo apt -y install certbot rclone
docker --version && docker compose version
```

Если Docker Hub недоступен из сети провайдера, используйте зеркало реестра провайдера (например, `cr.yandex/mirror` или `mirror.gcr.io`)
в `/etc/docker/daemon.json` → `"registry-mirrors"`.

---

## 5. Структура каталогов и получение кода

```bash
sudo mkdir -p /opt/hwp/{app,config,data/postgres,data/redis,data/uploads,backups/daily,backups/wal}
sudo chown -R deploy:deploy /opt/hwp
# PostgreSQL в образе alpine работает от uid 70 — ему нужен доступ к данным и WAL-архиву
sudo chown -R 70:70 /opt/hwp/data/postgres /opt/hwp/backups/wal
# API и worker работают от непривилегированного пользователя hwp внутри контейнера
sudo chmod 777 /opt/hwp/data/uploads
sudo chmod 700 /opt/hwp/config

git clone https://github.com/hastya/help-with-a-puppy.git /opt/hwp/app
cd /opt/hwp/app && git checkout main
```

| Каталог | Назначение |
|---|---|
| `/opt/hwp/app` | Код (git) |
| `/opt/hwp/config` | Секреты и конфигурация (не в git, права 600) |
| `/opt/hwp/data/postgres` | Данные PostgreSQL |
| `/opt/hwp/data/redis` | Данные Redis (AOF) |
| `/opt/hwp/data/uploads` | Файлы: документы ветпаспорта; с 0.2.0 также аватары, галерея питомцев, фото/видео занятий (`users/`, `pets/`), PDF соглашений (`legal/`) |
| `/opt/hwp/backups` | Локальные бэкапы и WAL-архив |

---

## 6. Секреты и конфигурация

### 6.1 Сгенерировать секреты

```bash
cd /opt/hwp/config
openssl rand -hex 24 > pg_password && chmod 600 pg_password
echo "PG:      $(cat pg_password)"
echo "REDIS:   $(openssl rand -hex 24)"
echo "JWT:     $(openssl rand -base64 48 | tr -d '\n')"
echo "PII_KEY: $(openssl rand -base64 32)"
echo "PEPPER:  $(openssl rand -hex 32)"
echo "ADMIN:   $(openssl rand -base64 18)"
```

Сохраните значения в менеджере паролей компании (например, Пассворк, Bitwarden, KeePassXC).

> **Критично.** `PII_ENC_KEY` шифрует ФИО пользователей, `HMAC_PEPPER` используется для поиска аккаунта по e-mail.
> Потеря или смена этих значений сделает зашифрованные данные нечитаемыми и сломает вход существующих пользователей.
> Если на локальном ПК уже есть данные, которые переносятся на сервер (раздел 9), используйте **те же** значения, что в `backend/.env` на ПК
> (и замените их на новые только при «чистом» запуске).

### 6.2 Заполнить файлы конфигурации

```bash
cp /opt/hwp/app/infra/prod/api.env.example     /opt/hwp/config/api.env
cp /opt/hwp/app/infra/prod/compose.env.example /opt/hwp/config/compose.env
cp /opt/hwp/app/infra/prod/admin-allow.conf.example /opt/hwp/config/admin-allow.conf
chmod 600 /opt/hwp/config/*.env
nano /opt/hwp/config/api.env           # подставьте секреты, домен, SMTP
nano /opt/hwp/config/compose.env       # PG_PASSWORD, REDIS_PASSWORD
nano /opt/hwp/config/admin-allow.conf  # IP офиса/VPN, с которых доступна админка
```

Ключевые параметры `api.env`:

| Переменная | Значение в production |
|---|---|
| `APP_ENV` | `production` — включает проверку, что dev-секреты заменены (API не стартует с секретами по умолчанию) |
| `PUBLIC_API_URL`, `WEB_URL`, `CORS_ORIGINS` | `https://api.<домен>`, `https://my.<домен>`, `https://my.<домен>,https://admin.<домен>` |
| `DATABASE_URL` | через PgBouncer: `postgresql://hwp:<PG>@pgbouncer:6432/hwp?schema=public&pgbouncer=true&connection_limit=10` |
| `DIRECT_DATABASE_URL` | напрямую: `postgresql://hwp:<PG>@postgres:5432/hwp?schema=public` (используется для миграций) |
| `REDIS_URL` | `redis://:<REDIS>@redis:6379` |
| `JWT_SECRET`, `PII_ENC_KEY`, `HMAC_PEPPER` | сгенерированные значения (6.1) |
| `SMTP_*`, `MAIL_FROM` | реквизиты почтового сервиса |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_OTP` | демо-аккаунт для модераторов RuStore (код смените на свой) |
| `RUSTORE_PUSH_PROJECT_ID`, `RUSTORE_PUSH_SERVICE_TOKEN` | из консоли RuStore (если пусто — работает только центр уведомлений) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | первый суперадмин (создаётся, только если сотрудников в БД нет) |
| `ADMIN_TOTP_REQUIRED` | `true` (обязательно в production) |
| `WORKER_IN_PROCESS`, `CRON_ENABLED` | задаются в compose: у `api` — `false`, у `worker` — `true` (задачи не дублируются) |

### 6.3 Домен в конфигурации Nginx

```bash
cd /opt/hwp/app/infra/prod
sed -i 's/helpwithapet.ru/ВАШ-ДОМЕН.ru/g' nginx/conf.d/hwp.conf
```

---

## 7. TLS-сертификаты (Let's Encrypt)

Первичный выпуск (Nginx ещё не запущен, порт 80 свободен):

```bash
sudo certbot certonly --standalone --cert-name ВАШ-ДОМЕН.ru \
  -d api.ВАШ-ДОМЕН.ru -d my.ВАШ-ДОМЕН.ru -d admin.ВАШ-ДОМЕН.ru \
  --email admin@ВАШ-ДОМЕН.ru --agree-tos --no-eff-email
sudo mkdir -p /var/www/certbot
```

Автопродление (через webroot работающего Nginx) — добавьте в `sudo crontab -e`:

```cron
17 4 * * * certbot renew --quiet --webroot -w /var/www/certbot --deploy-hook "docker exec hwp-nginx-1 nginx -s reload"
```

Если используется сертификат провайдера/корпоративный — положите файлы в `/etc/letsencrypt/live/ВАШ-ДОМЕН.ru/{fullchain,privkey}.pem`
или поправьте пути в `nginx/conf.d/hwp.conf`.

---

## 8. Первый запуск

```bash
cd /opt/hwp/app/infra/prod
docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env build
docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env up -d
# Проверка синтаксиса Nginx (домен, сертификаты, admin-allow.conf); при ошибке: logs nginx
docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env exec nginx nginx -t
docker compose -f docker-compose.prod.yml --env-file /opt/hwp/config/compose.env ps
```

Что происходит при старте:
1. `postgres` инициализирует кластер (`--data-checksums`, scram-sha-256).
2. `migrate` выполняет `prisma migrate deploy` (через `DIRECT_DATABASE_URL`) и `seed` — заполняет справочники
   из `backend/prisma/seed-data/*.json` и создаёт первого суперадмина. Seed идемпотентен: повторный запуск не создаёт дублей.
3. `api`, `worker`, `web`, `nginx` стартуют после успешной миграции.

Для удобства создайте алиас: `echo "alias dc='docker compose -f /opt/hwp/app/infra/prod/docker-compose.prod.yml --env-file /opt/hwp/config/compose.env'" >> ~/.bashrc && source ~/.bashrc`
(далее в инструкции — `dc`).

> Демо-клиники из seed имеют телефоны-заглушки. До публикации замените их в админке (Справочники → Клиники) реальными проверенными данными.
> Демо-пользователь `REVIEW_ACCOUNT_EMAIL` нужен модераторам RuStore — не удаляйте его.

---

## 9. Перенос данных с локального ПК

Выполняйте, если на ПК уже есть данные, которые нужно сохранить (заполненные справочники, тестовые пользователи).
При «чистом» запуске раздел пропустите — справочники создаст seed.

**На локальном ПК** (стенд из `infra/docker-compose.yml`):

```bash
cd infra
docker compose exec -T postgres pg_dump -U hwp -Fc hwp > hwp_local.dump
docker compose cp api:/app/uploads ./uploads_local          # файлы пользователей
# Если запускали без Docker: pg_dump -U hwp -h localhost -Fc hwp > hwp_local.dump ; uploads лежат в backend/uploads
scp hwp_local.dump deploy@<IP>:/opt/hwp/backups/
scp -r uploads_local deploy@<IP>:/opt/hwp/backups/
```

**На сервере:**

```bash
dc stop api worker web
dc exec -T postgres psql -U hwp -d postgres -c "DROP DATABASE hwp WITH (FORCE);" -c "CREATE DATABASE hwp OWNER hwp;"
docker run --rm --network hwp_backend -v /opt/hwp/backups:/b -e PGPASSWORD=$(cat /opt/hwp/config/pg_password) postgres:16-alpine \
  pg_restore -h postgres -U hwp -d hwp --no-owner /b/hwp_local.dump
cp -r /opt/hwp/backups/uploads_local/. /opt/hwp/data/uploads/
dc up -d migrate && dc up -d                                 # применит недостающие миграции
```

Обязательно: `PII_ENC_KEY` и `HMAC_PEPPER` в `/opt/hwp/config/api.env` должны совпадать с ПК (см. 6.1).
После переноса удалите/смените тестовые аккаунты сотрудников (`admin@helpwithapet.local`, `manager@...`) в разделе «Команда и роли».

---

## 10. Проверка после запуска

```bash
curl -fs https://api.ВАШ-ДОМЕН.ru/api/v1/health                 # {"status":"ok","env":"production",...}
curl -fs https://api.ВАШ-ДОМЕН.ru/api/v1/catalog/app-config | head -c 200
curl -I https://my.ВАШ-ДОМЕН.ru                                  # 200
curl -I https://admin.ВАШ-ДОМЕН.ru                               # 403 с неразрешённого IP, 302 → /admin с разрешённого
dc logs --tail=50 api worker
```

Функциональная проверка:
1. Вход в админку `https://admin.<домен>/admin/login` под `SEED_ADMIN_EMAIL` → подключение 2FA по QR → смена пароля в «Мой профиль».
2. Создание сотрудников с нужными ролями («Команда и роли»), отключение тестовых.
3. Вход в веб-кабинет `https://my.<домен>` по e-mail — письмо с кодом должно прийти на реальную почту.
4. Мобильное приложение (раздел 11) — вход, добавление питомца, тестовая push-рассылка на себя.
5. Проверка SSL: <https://www.ssllabs.com/ssltest/> (ожидается A/A+).

---

## 11. Мобильное приложение: переключение на боевой сервер

Release-сборка обращается только по HTTPS (http запрещён `network_security_config`). Адрес задаётся при сборке:

```bash
cd android
./gradlew bundleRustoreRelease -PprodApiUrl=https://api.ВАШ-ДОМЕН.ru/api/v1/     # AAB для RuStore
./gradlew assembleRustoreRelease -PprodApiUrl=https://api.ВАШ-ДОМЕН.ru/api/v1/   # APK
```

Значение по умолчанию — в `android/app/build.gradle.kts` (`prodApiUrl`). Пользователь также может сменить адрес на экране входа
(«Адрес сервера»), но для публичной версии это не требуется. Подпись и публикация — `docs/RUSTORE_PUBLISHING.md`.

В админке «Справочники → Версии приложения» задайте `latestVersionCode`/`minVersionCode` и ссылку на RuStore — приложение использует их
для подсказки об обновлении.

---

## 12. Бэкапы и восстановление

**Что настроено:**
- WAL-архивирование PostgreSQL в `/opt/hwp/backups/wal` (параметры `archive_mode/archive_command` в compose) — позволяет восстановление на момент времени.
- Ежедневный скрипт `infra/scripts/backup.sh`: `pg_dump -Fc` + архив uploads, проверка дампа, хранение 14 дней, копия в S3 через rclone.

```bash
# Настройка копии в S3 (Yandex Object Storage: endpoint storage.yandexcloud.net)
rclone config        # создайте remote с именем s3backup, тип s3, provider Other/Yandex, ключи сервисного аккаунта
# Расписание
crontab -e
30 3 * * * /opt/hwp/app/infra/scripts/backup.sh >> /opt/hwp/backups/backup.log 2>&1
```

Цели по ТЗ: RPO ≤ 15 минут (WAL), RTO ≤ 4 часа. Для RPO 15 минут WAL-файлы также должны копироваться за пределы сервера:
рекомендуется настроить [WAL-G](https://github.com/wal-g/wal-g) с отправкой в S3 (`archive_command = 'wal-g wal-push %p'`)
или перейти на Managed PostgreSQL провайдера с PITR «из коробки».

**Восстановление из дампа:**

```bash
dc stop api worker
dc exec -T postgres psql -U hwp -d postgres -c "DROP DATABASE hwp WITH (FORCE);" -c "CREATE DATABASE hwp OWNER hwp;"
docker run --rm --network hwp_backend -v /opt/hwp/backups/daily:/b -e PGPASSWORD=$(cat /opt/hwp/config/pg_password) postgres:16-alpine \
  pg_restore -h postgres -U hwp -d hwp --no-owner /b/hwp_YYYYMMDD_HHMM.dump
tar -xzf /opt/hwp/backups/daily/uploads_YYYYMMDD_HHMM.tar.gz -C /opt/hwp/data
dc up -d
```

Раз в квартал проводите тестовое восстановление на отдельной машине и фиксируйте время (проверка RTO).
Секреты (`/opt/hwp/config`) храните отдельно от бэкапов данных — в менеджере паролей.

---

## 13. Мониторинг и логи

| Что | Как |
|---|---|
| Доступность | Внешний мониторинг `https://api.<домен>/api/v1/health` каждую минуту (UptimeRobot, Яндекс Мониторинг, Zabbix) с оповещением в Telegram |
| Логи | `dc logs -f api worker nginx`; у каждого запроса есть `request_id` (в ответах об ошибках и в логе Nginx) |
| Ресурсы | `docker stats`; на сервере — node_exporter + Prometheus/Grafana или мониторинг облака |
| Очереди push | Админка → Дашборд (очередь push, ошибки), раздел «Система» |
| БД | медленные запросы > 500 мс пишутся в лог PostgreSQL (`log_min_duration_statement`) |
| Диск | оповещение при заполнении > 80 % (данные, бэкапы, логи Docker) |

Рекомендуется (дорожная карта): Sentry/GlitchTip для ошибок API и приложения, Loki для централизованных логов.

---

## 14. Обновление версии и откат

```bash
/opt/hwp/app/infra/scripts/deploy.sh main      # или тег релиза: deploy.sh v0.2.0
```

Скрипт выполняет `git pull`, пересобирает образы, запускает миграции (`migrate`) и перезапускает сервисы, затем проверяет health.
Миграции Prisma применяются только «вперёд»; перед обновлением с миграциями сделайте внеплановый бэкап (`backup.sh`).

Откат: `deploy.sh <предыдущий тег>`. Если новая миграция несовместима со старым кодом — восстановите БД из бэкапа, сделанного перед обновлением.

Окно обслуживания для крупных обновлений — ночью по МСК; пользователи мобильного приложения не теряют локальные напоминания о лекарствах
(они работают без сервера).

---

## 15. Масштабирование и дальнейшие шаги

| Задача | Действие |
|---|---|
| Рост нагрузки на API | увеличить `replicas` у `api` и перечислить реплики в `upstream api_upstream` (или вынести на 2+ сервера за балансировщик облака) |
| БД | Managed PostgreSQL провайдера (реплика для чтения, PITR, автоматические бэкапы); `DATABASE_URL` → адрес пула, `DIRECT_DATABASE_URL` → мастер |
| Файлы пользователей | реализовать `S3Driver` в `backend/src/modules/storage/storage.service.ts` (Yandex Object Storage, приватный бакет, presigned URL ≤ 300 с) и переключить `STORAGE_DRIVER=s3`; перенести `/opt/hwp/data/uploads` в бакет (`rclone copy`) |
| Redis | Managed Redis при нескольких серверах API |
| Push | подключить RuStore Push SDK в приложении и ключи на сервере (`docs/RUSTORE_PUBLISHING.md`) |
| CI/CD | GitHub Actions (`.github/workflows/ci.yml`) уже собирает и тестирует; добавить публикацию образов в Container Registry и деплой по тегу |
| Стенды | отдельный stage-сервер с `APP_ENV=stage` и копией конфигурации |

---

## 16. Чек-лист безопасности перед запуском

- [ ] Все секреты сгенерированы заново (кроме случая переноса данных, раздел 9), `APP_ENV=production` — API стартует без ошибки конфигурации.
- [ ] `/opt/hwp/config` — права 700/600, файлы не в git.
- [ ] SSH только по ключам, root-вход запрещён, ufw включён (22, 80, 443), fail2ban работает.
- [ ] Админка открывается только с IP из `admin-allow.conf`, у всех сотрудников подключена 2FA, тестовые аккаунты удалены.
- [ ] Пароль первого суперадмина сменён после входа.
- [ ] Демо-клиники заменены реальными; оферта и политика конфиденциальности проверены юристом и опубликованы PDF в админке «Соглашения» (с 0.2.0).
- [ ] Уведомление Роскомнадзора об обработке ПДн подано, оператор ПДн указан в политике.
- [ ] Бэкапы выполняются, копия уходит за пределы сервера, тестовое восстановление проведено.
- [ ] Внешний мониторинг health и оповещения настроены.
- [ ] Почтовый домен: SPF, DKIM, DMARC; тестовое письмо с кодом пришло не в спам.
- [ ] `REVIEW_ACCOUNT_OTP` сменён с `111111` на собственный код и передан модераторам RuStore.

---

## 17. Обновление до версии 0.2.0

Раздел для сервера, где уже работает 0.1.0. Для чистой установки достаточно разделов 1–11: все миграции 0.2.0 применятся при первом запуске.

### 17.1 Что меняется на сервере

| Что | Изменение |
|---|---|
| База данных | 5 новых миграций: `20261218000000_v020_stage1` (схема), `…0100` роли и справочники, `…0200` параметры веса, `…0300` справочники питания, `…0400` соглашения. Применяются сервисом `migrate` автоматически |
| Зависимости API | новый пакет `sharp` (обработка фото). Его готовые сборки для Linux (glibc и musl) уже в `package-lock.json`; образ `node:22-bookworm-slim` дополнительных пакетов не требует |
| Nginx | `client_max_body_size` поднят с 26 до 110 МБ (видео занятий и галереи до 100 МБ), таймауты прокси — 120 с. Файлы: `infra/prod/nginx/nginx.conf`, `conf.d/proxy.inc` |
| Хранилище | в `/opt/hwp/data/uploads` появляются `users/`, `pets/`, `legal/`. Бэкап (`backup.sh`) архивирует весь каталог — правок не нужно, но объём бэкапа вырастет из-за видео |
| Диск | загрузки сначала пишутся во временный каталог контейнера (`/tmp/hwp-upload`), затем переносятся в uploads. Держите свободными ≥ 5 ГБ на диске Docker |
| Фоновые задачи | `StorageSweeperService` в `worker` ежедневно в 03:30 UTC (06:30 МСК — в контейнерах часовой пояс UTC) удаляет файлы удалённых пользователей и питомцев старше суток. С бэкапом в 03:30 МСК не пересекается |
| Исходящий доступ | импорт видео из Rutube/VK в админке ходит на `rutube.ru`, `api.vk.com`. Если исходящий трафик сервера ограничен, разрешите HTTPS к этим доменам |
| Переменные окружения | новых нет, `api.env` и `compose.env` не меняются |
| Скрипт `deploy.sh` | теперь работает и с тегом релиза (`deploy.sh v0.2.0` после создания тега): для тега `git pull` не выполняется |
| Web-образ | исправлена сборка: папка `public` создаётся при сборке, если её нет |
| Приложение | `versionName` 0.2.0, `versionCode` 2 — в админке «Версии приложения» задайте `latestVersionCode = 2` |

### 17.2 Порядок обновления

```bash
# 1. Внеплановый бэкап (миграции необратимы)
/opt/hwp/app/infra/scripts/backup.sh

# 2. Обновление кода, образов, миграций и перезапуск
cd /opt/hwp/app && git fetch --all
/opt/hwp/app/infra/scripts/deploy.sh main         # 0.2.0 слита в main; можно указать тег релиза

# 3. Nginx перечитывает конфигурацию только при перезапуске контейнера
dc exec nginx nginx -t && dc restart nginx
dc exec nginx nginx -T | grep -E "client_max_body_size|proxy_read_timeout"   # 110m и 120s

# 4. Миграции применились
dc logs migrate | tail -20                        # "All migrations have been successfully applied"
dc exec -T postgres psql -U hwp -d hwp -c 'SELECT migration_name FROM _prisma_migrations ORDER BY finished_at DESC LIMIT 5;'
```

Если правили `nginx/conf.d/hwp.conf` под свой домен (6.3), `git pull` в `deploy.sh` может остановиться на конфликте. Тогда:
`git stash && deploy.sh main && git stash pop`, проверьте домен в `hwp.conf` и выполните `dc restart nginx`.

### 17.3 Проверка после обновления

```bash
curl -fs https://api.ВАШ-ДОМЕН.ru/api/v1/health
curl -fs https://api.ВАШ-ДОМЕН.ru/api/v1/legal/current          # terms и privacy, версия 1.0
dc logs --tail=50 api worker | grep -iE "error|sharp" || echo "ошибок нет"
```

Функционально:
1. Админка → «Соглашения»: загрузите PDF оферты и политики, опубликуйте. При входе в веб-кабинет и приложение пользователь должен увидеть запрос на подтверждение новой версии.
2. Веб-кабинет → «Настройки»: загрузите фото профиля (JPEG/PNG/WebP до 10 МБ) — проверка `sharp`.
3. Приложение → «Дрессировка» → «История занятий»: прикрепите к занятию видео 50–100 МБ — проверка лимита Nginx.
4. Админка → «Пользователи» → карточка → «Управление»: блокировка и разблокировка тестового пользователя.

### 17.4 Перенос 0.2.0 с локального ПК

Как в разделе 9: дамп БД и копия `uploads` целиком (теперь в нём аватары, медиа и PDF соглашений). После `pg_restore` запуск `dc up -d migrate` применит недостающие миграции 0.2.0. `PII_ENC_KEY` и `HMAC_PEPPER` должны совпадать с ПК — в 0.2.0 ими шифруются и контакты пользователей (`UserContact`, `phoneMainEnc`).

### 17.5 Откат на 0.1.0

Миграции 0.2.0 обратно не откатываются, а код 0.1.0 не ждёт новых таблиц и необязательного владельца питомца. Откат — только восстановлением БД из бэкапа шага 17.2.1 (раздел 12), затем `deploy.sh <тег 0.1.0>`. Файлы, загруженные после обновления, при этом потеряются.

