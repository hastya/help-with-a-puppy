package ru.helpwithapet.app

import android.app.Application
import android.os.Build
import kotlinx.coroutines.flow.MutableStateFlow
import ru.helpwithapet.app.data.ApiClient
import ru.helpwithapet.app.data.DeviceInfo
import ru.helpwithapet.app.data.OfflineCache
import ru.helpwithapet.app.data.Prefs
import ru.helpwithapet.app.notify.Notifier
import ru.helpwithapet.app.notify.PollWorker
import ru.helpwithapet.app.push.PushRegistrar

/**
 * Точка входа приложения и простой DI-контейнер (без Hilt — меньше зависимостей и время сборки).
 * Доступ из любого места: HwpApp.instance.api / prefs / cache.
 */
class HwpApp : Application() {
    lateinit var prefs: Prefs; private set
    lateinit var client: ApiClient; private set
    lateinit var cache: OfflineCache; private set

    /** UI подписан на это событие: при отзыве сессии переходит на экран входа */
    val loggedOut = MutableStateFlow(0)

    val api get() = client.api

    override fun onCreate() {
        super.onCreate()
        instance = this
        prefs = Prefs(this)
        client = ApiClient(prefs) { loggedOut.value++ }
        cache = OfflineCache(this)
        Notifier.createChannels(this)
        if (prefs.isLoggedIn) {
            PollWorker.schedule(this)
            PushRegistrar.register(this)
        }
    }

    fun deviceInfo() = DeviceInfo(
        installId = prefs.installId, appFlavor = BuildConfig.STORE, appVersion = BuildConfig.VERSION_NAME,
        model = "${Build.MANUFACTURER} ${Build.MODEL}", osVersion = "Android ${Build.VERSION.RELEASE}",
    )

    companion object { lateinit var instance: HwpApp; private set }
}
