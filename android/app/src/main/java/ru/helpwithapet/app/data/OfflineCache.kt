package ru.helpwithapet.app.data

import android.content.Context
import java.io.File

/**
 * Офлайн-кеш критичных справочников (ТЗ: SOS-клиники, стоп-лист продуктов, симптомы доступны без сети).
 * MVP: JSON-файл во внутреннем хранилище приложения (не попадает в бэкап).
 * TODO(roadmap): перевести на Room + SQLCipher вместе с офлайн-очередью записей.
 */
class OfflineCache(context: Context) {
    private val file = File(context.filesDir, "offline_bundle.json")
    @Volatile private var memory: OfflineBundle? = null

    fun get(): OfflineBundle? = memory ?: runCatching {
        if (file.exists()) AppJson.decodeFromString(OfflineBundle.serializer(), file.readText()) else null
    }.getOrNull()?.also { memory = it }

    fun put(b: OfflineBundle) {
        memory = b
        file.writeText(AppJson.encodeToString(OfflineBundle.serializer(), b))
    }

    /** Загружает свежую версию; при отсутствии сети возвращает сохранённую */
    suspend fun refresh(api: HwpApi): OfflineBundle? = runCatching { api.offlineBundle().also { put(it) } }.getOrNull() ?: get()
}
