package ru.helpwithapet.app.data

import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import ru.helpwithapet.app.BuildConfig
import java.io.IOException
import java.util.concurrent.TimeUnit

val AppJson = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false; encodeDefaults = true }

/**
 * Сборка Retrofit-клиента.
 *  - AuthInterceptor добавляет Bearer access-токен;
 *  - TokenAuthenticator на 401 один раз обновляет пару токенов (ротация refresh, ТЗ §2.1.3) и повторяет запрос;
 *    если refresh отклонён — сессия очищается и [onLoggedOut] переводит UI на экран входа.
 *  - Базовый URL берётся из Prefs.serverUrl; при смене адреса клиент пересоздаётся ([rebuild]).
 */
class ApiClient(private val prefs: Prefs, private val onLoggedOut: () -> Unit) {
    @Volatile var api: HwpApi = build(); private set

    fun rebuild() { api = build() }

    private fun build(): HwpApi {
        val base = prefs.serverUrl
        val http = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .addInterceptor(Interceptor { chain ->
                val b = chain.request().newBuilder().header("Accept-Language", "ru").header("X-App-Flavor", BuildConfig.STORE).header("X-App-Version", BuildConfig.VERSION_NAME)
                prefs.accessToken?.let { if (chain.request().header("Authorization") == null) b.header("Authorization", "Bearer $it") }
                chain.proceed(b.build())
            })
            .authenticator(TokenAuthenticator(base))
            .apply {
                if (BuildConfig.DEBUG) addInterceptor(HttpLoggingInterceptor().setLevel(HttpLoggingInterceptor.Level.BASIC))
            }
            .build()
        return Retrofit.Builder().baseUrl(base).client(http)
            .addConverterFactory(AppJson.asConverterFactory("application/json".toMediaType()))
            .build().create(HwpApi::class.java)
    }

    private inner class TokenAuthenticator(private val base: String) : Authenticator {
        private val lock = Any()
        override fun authenticate(route: Route?, response: Response): Request? {
            if (response.request.url.encodedPath.contains("/auth/")) return null
            if (responseCount(response) >= 2) return null
            synchronized(lock) {
                val sentToken = response.request.header("Authorization")?.removePrefix("Bearer ")
                val current = prefs.accessToken
                // Другой поток уже обновил токен — просто повторяем запрос с новым
                if (current != null && current != sentToken) return response.request.newBuilder().header("Authorization", "Bearer $current").build()
                val refresh = prefs.refreshToken ?: return null.also { logout() }
                val ok = try {
                    val req = Request.Builder().url(base + "auth/refresh")
                        .post(AppJson.encodeToString(RefreshReq.serializer(), RefreshReq(refresh)).toRequestBody("application/json".toMediaType())).build()
                    OkHttpClient().newCall(req).execute().use { r ->
                        if (!r.isSuccessful) null else AppJson.decodeFromString(TokenResp.serializer(), r.body!!.string())
                    }
                } catch (e: IOException) { return null }
                if (ok == null) { logout(); return null }
                prefs.accessToken = ok.accessToken; prefs.refreshToken = ok.refreshToken
                return response.request.newBuilder().header("Authorization", "Bearer ${ok.accessToken}").build()
            }
        }
        private fun logout() { prefs.clearSession(); onLoggedOut() }
        private fun responseCount(r: Response): Int { var c = 1; var p = r.priorResponse; while (p != null) { c++; p = p.priorResponse }; return c }
    }
}

/** Человекочитаемый текст ошибки (RFC 7807 detail с сервера или сетевая ошибка). */
fun Throwable.userMessage(): String = when (this) {
    is HttpException -> runCatching {
        AppJson.decodeFromString(ApiProblem.serializer(), response()?.errorBody()?.string() ?: "").detail
    }.getOrNull() ?: "Ошибка сервера (${code()})"
    is java.net.ConnectException, is java.net.UnknownHostException -> "Нет связи с сервером. Проверьте интернет и адрес сервера"
    is java.net.SocketTimeoutException -> "Сервер не отвечает. Попробуйте позже"
    is IOException -> "Проблема с сетью: ${message ?: ""}"
    else -> message ?: "Неизвестная ошибка"
}
