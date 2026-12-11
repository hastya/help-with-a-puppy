package ru.helpwithapet.app.push

import android.content.Context
import android.util.Log
import ru.helpwithapet.app.BuildConfig

/**
 * Регистрация push-токена (ТЗ §2.11).
 *
 * Схема доставки в MVP — «двухконтурная»:
 *  1) Центр уведомлений: сервер пишет каждое уведомление в /me/notifications,
 *     приложение опрашивает его через WorkManager (PollWorker, ~15 мин) и показывает локальное уведомление.
 *     Работает без Google/RuStore сервисов — гарантированная доставка.
 *  2) Мгновенный push через RuStore Push SDK (флейвор rustore) / FCM (флейвор play).
 *
 * ДЛЯ РАЗРАБОТЧИКА — подключение RuStore Push:
 *  - в консоли RuStore создать проект push → получить project_id и сервисный токен;
 *  - собрать с -PrustorePushProjectId=<id>, добавить зависимость ru.rustore.sdk:pushclient (см. docs/RUSTORE_PUBLISHING.md);
 *  - в onNewToken вызвать api.pushToken(PushTokenReq(installId, "rustore", token, "rustore"));
 *  - на сервере RUSTORE_PUSH_PROJECT_ID и RUSTORE_PUSH_TOKEN в .env.
 *  Пока project_id пустой — работает только контур 1.
 */
object PushRegistrar {
    fun register(context: Context) {
        if (BuildConfig.RUSTORE_PUSH_PROJECT_ID.isBlank()) {
            Log.i("Push", "RuStore Push не настроен: уведомления доставляются через центр уведомлений (опрос)")
            return
        }
        // TODO(RuStore Push SDK): RuStorePushClient.init(application, BuildConfig.RUSTORE_PUSH_PROJECT_ID)
        //   RuStorePushClient.getToken().addOnSuccessListener { token -> отправить на /me/devices/push-token }
    }
}
