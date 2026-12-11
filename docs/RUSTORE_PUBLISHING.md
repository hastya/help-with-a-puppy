# Help with a pet — публикация в RuStore (бесплатное приложение)

Актуальные правила всегда сверяйте с официальной справкой RuStore:
[публикация](https://www.rustore.ru/help/developers/publishing-and-verifying-apps/app-publication),
[правила модерации](https://www.rustore.ru/help/developers/publishing-and-verifying-apps/requirement-apps),
[подпись APK/AAB](https://www.rustore.ru/help/developers/publishing-and-verifying-apps/app-publication/apk-signature),
[загрузка AAB](https://www.rustore.ru/help/developers/publishing-and-verifying-apps/app-publication/new-version-app/upload-aab).

## 1. Аккаунт разработчика

1. Зайдите в [RuStore Консоль](https://console.rustore.ru) через VK ID.
2. Зарегистрируйтесь как физлицо, ИП или юрлицо (для юрлица/ИП потребуется электронная подпись). Регистрация бесплатна.
3. Для бесплатного приложения договор на выплаты не нужен.

## 2. Ключ подписи (делается один раз, хранится вечно)

Все версии приложения должны быть подписаны **одним и тем же** ключом. Потеря ключа = невозможность обновить приложение.

```bash
cd android
mkdir -p keystore
keytool -genkeypair -v -keystore keystore/release.jks -alias hwp -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Help with a pet, O=<Организация>, L=<Город>, C=RU"
```

Создайте `android/keystore.properties` (файл и ключ исключены из git в `.gitignore`):

```properties
storeFile=keystore/release.jks
storePassword=<пароль хранилища>
keyAlias=hwp
keyPassword=<пароль ключа>
```

Сделайте 2 резервные копии `release.jks` и паролей (менеджер паролей компании + офлайн-носитель).
Если `keystore.properties` отсутствует, release собирается с debug-ключом — такую сборку **нельзя** загружать в RuStore.

## 3. Сборка релиза

```bash
cd android
# APK (проще всего для первой публикации)
./gradlew assembleRustoreRelease -PprodApiUrl=https://api.<домен>/api/v1/
#   → app/build/outputs/apk/rustore/release/app-rustore-release.apk
# или AAB (требует заранее загрузить подпись приложения в консоль, см. справку по AAB)
./gradlew bundleRustoreRelease -PprodApiUrl=https://api.<домен>/api/v1/
```

Перед каждой новой версией увеличьте `versionCode` (и `versionName`) в `android/app/build.gradle.kts`.
Параметры сборки: `applicationId = ru.helpwithapet.app`, `minSdk 26` (Android 8.0), `targetSdk 35`, R8-минификация включена.

Проверка подписи: `$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs app-rustore-release.apk`.

## 4. Карточка приложения

| Поле | Рекомендация |
|---|---|
| Название | Help with a pet (до 30 символов) |
| Краткое описание (до 80) | Здоровье, питание и воспитание собаки: прививки, лекарства, вес, дрессировка |
| Полное описание | Возможности из README: календарь прививок и обработок, напоминания о лекарствах офлайн, норма веса по породе, расчёт порций, план дрессировки и советы специалистов, SOS: симптомы, стоп-лист продуктов, клиники 24/7, отчётность |
| Категория | Образ жизни / Здоровье (уточнить в консоли) |
| Возрастной рейтинг | 0+ (контент без ограничений; регистрация 18+ проверяется в приложении) |
| Цена | Бесплатно, без встроенных покупок |
| Иконка | 512×512 PNG (исходник — `android/app/src/main/res/drawable/ic_paw.xml`, экспортируйте с фоном #E27D60) |
| Скриншоты | 3–8 вертикальных скриншотов: Сегодня, карточка питомца, вес, лекарства, дрессировка, SOS |
| Политика конфиденциальности | `https://my.<домен>/privacy` (на русском, обязательна — приложение обрабатывает ПДн) |
| Контакты поддержки | e-mail поддержки компании |

Медицинская оговорка «Сервис не оказывает ветеринарные услуги и не заменяет очный осмотр» уже есть в приложении — продублируйте её в описании.

## 5. Доступ для модераторов

В поле «Комментарий для модератора» укажите демо-аккаунт:

```
Вход по e-mail без пароля. Демо-аккаунт: demo@helpwithapet.ru, код подтверждения: <REVIEW_ACCOUNT_OTP с сервера>.
Письмо не отправляется — используйте указанный код. В аккаунте есть питомец с данными для проверки всех разделов.
```

Демо-аккаунт задаётся на сервере переменными `REVIEW_ACCOUNT_EMAIL` / `REVIEW_ACCOUNT_OTP` и создаётся seed-скриптом.
Для него не действуют лимиты запроса кода. Не меняйте код, пока версия на модерации.

## 6. RuStore Push (мгновенные уведомления)

Сейчас уведомления доставляются через центр уведомлений (фоновая проверка ~раз в 15 минут) и локальные напоминания о лекарствах.
Чтобы включить мгновенный push:

1. В RuStore Консоли → «Push-уведомления» → создайте проект для `ru.helpwithapet.app` и укажите отпечаток подписи release-ключа.
   Получите **Project ID** и **сервисный токен**.
2. Сервер: в `/opt/hwp/config/api.env` задайте `RUSTORE_PUSH_PROJECT_ID` и `RUSTORE_PUSH_SERVICE_TOKEN`, перезапустите `api`/`worker`.
   Отправка уже реализована в `backend/src/modules/push` (RuStore Push API v1).
3. Приложение: добавьте зависимость `ru.rustore.sdk:pushclient:<актуальная версия>` по
   [документации SDK](https://www.rustore.ru/help/sdk/push-notifications), реализуйте в `push/PushRegistrar.kt`
   инициализацию `RuStorePushClient.init(...)` и отправку токена на `POST /me/devices/push-token` (места помечены `TODO(RuStore Push SDK)`),
   добавьте сервис-обработчик входящих сообщений (показ через `Notifier.show` с `channelId` из data).
4. Соберите с `-PrustorePushProjectId=<Project ID>`.
5. Проверка: push работает, только если на устройстве установлен RuStore, а подпись и `applicationId` совпадают с загруженными в консоль.

## 7. Чек-лист перед отправкой на модерацию

- [ ] Сервер развёрнут по `docs/SERVER_DEPLOYMENT.md`, `https://api.<домен>/api/v1/health` отвечает.
- [ ] Release подписан собственным ключом, `versionCode` больше предыдущего.
- [ ] Вход по e-mail работает на реальной почте; демо-аккаунт работает.
- [ ] Реальные клиники вместо демо-записей в справочнике.
- [ ] Политика конфиденциальности и оферта опубликованы и проверены юристом.
- [ ] Скриншоты и описание соответствуют функциональности версии.
- [ ] Приложение проверено на 2–3 устройствах (Android 8, 13+, разные производители).

Сроки модерации — обычно несколько рабочих дней; замечания модератора приходят в консоль и на почту.
