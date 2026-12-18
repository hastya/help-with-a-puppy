package ru.helpwithapet.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import ru.helpwithapet.app.BuildConfig
import java.util.UUID

/**
 * Защищённое хранилище (ТЗ §3.4: токены только в Keystore-защищённом хранилище).
 * EncryptedSharedPreferences шифрует ключи и значения AES-256 мастер-ключом из Android Keystore.
 *
 * Хранится: access/refresh токены, адрес сервера (меняется на экране входа — удобно на этапе,
 * когда сервер = локальный ПК), installId устройства, курсор опроса уведомлений.
 *
 * v0.2.0 (этап 4.1): добавлены trustToken / trustEmail — «доверенное устройство» (вход без кода из письма, 30 дней скользящее окно).
 * clearSession() доверие не трогает; его сбрасывает clearTrust() — кнопка «Выйти» и удаление аккаунта.
 */
class Prefs(context: Context) {
    private val sp: SharedPreferences = try {
        val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
            context, "hwp_secure", key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    } catch (e: Exception) {
        // Редкий случай: повреждён Keystore после восстановления устройства → сбрасываем хранилище
        context.deleteSharedPreferences("hwp_secure")
        val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
            context, "hwp_secure", key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var accessToken: String?
        get() = sp.getString("access", null)
        set(v) = sp.edit().putString("access", v).apply()
    var refreshToken: String?
        get() = sp.getString("refresh", null)
        set(v) = sp.edit().putString("refresh", v).apply()

    /** Базовый URL API c завершающим слешем, например http://192.168.1.10:3001/api/v1/ */
    var serverUrl: String
        get() = sp.getString("server", null) ?: BuildConfig.API_BASE_URL
        set(v) = sp.edit().putString("server", normalizeUrl(v)).apply()

    val installId: String
        get() = sp.getString("install", null) ?: UUID.randomUUID().toString().also { sp.edit().putString("install", it).apply() }

    /** serverTime последнего успешного опроса /me/notifications */
    var notificationsSince: String?
        get() = sp.getString("notif_since", null)
        set(v) = sp.edit().putString("notif_since", v).apply()

    var activePetId: String?
        get() = sp.getString("active_pet", null)
        set(v) = sp.edit().putString("active_pet", v).apply()

    var themeMode: String
        get() = sp.getString("theme", "system") ?: "system"
        set(v) = sp.edit().putString("theme", v).apply()

    /** Токен «доверенного устройства» (POST /auth/trust) и e-mail, к которому он привязан */
    var trustToken: String?
        get() = sp.getString("trust", null)
        set(v) = sp.edit().putString("trust", v).apply()
    var trustEmail: String?
        get() = sp.getString("trust_email", null)
        set(v) = sp.edit().putString("trust_email", v).apply()

    fun saveTrust(email: String, token: String) {
        trustEmail = email.trim().lowercase()
        trustToken = token
    }

    fun clearTrust() {
        sp.edit().remove("trust").remove("trust_email").apply()
    }

    val isLoggedIn get() = refreshToken != null

    fun clearSession() {
        sp.edit().remove("access").remove("refresh").remove("notif_since").remove("active_pet").apply()
    }

    companion object {
        fun normalizeUrl(raw: String): String {
            var u = raw.trim()
            if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://$u"
            u = u.trimEnd('/')
            if (!u.endsWith("/api/v1")) u += "/api/v1"
            return "$u/"
        }
    }
}
