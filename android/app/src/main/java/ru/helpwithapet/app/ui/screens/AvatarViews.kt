package ru.helpwithapet.app.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.util.LruCache
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.userMessage
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.7). ДЛЯ РАЗРАБОТЧИКА: аватары профиля и питомцев (галерея питомца намеренно не реализована).
 *  - RemoteAvatar: круглая картинка по ссылке; пока грузится или при ошибке — прежний Avatar с буквой (HomeScreens.kt).
 *    Библиотека для картинок (Coil и т.п.) в проект не добавлялась: картинка качается OkHttp и декодируется BitmapFactory,
 *    кеш — в памяти (LruCache, 32 шт.). Сервер отдаёт квадрат 512×512 WebP, поэтому масштабирование не нужно. Относительные ссылки
 *    (начинающиеся с «/») дополняются адресом сервера из настроек.
 *  - EditableAvatar: аватар с диалогом «Выбрать фото / Удалить». Допустимы JPEG, PNG, WebP до 10 МБ (HEIC сервер не принимает, конвертации
 *    на устройстве нет — показывается подсказка). Не более 10 загрузок в минуту (лимит сервера). Помощник (caretaker) аватар питомца
 *    менять не может: для него аватар только просматривается (canEdit = false).
 * Маршруты: POST/DELETE me/avatar, POST/DELETE pets/:id/avatar (user-avatars.controller.ts). Ссылка в ответе подписана и живёт около часа.
 */
private object AvatarLoader {
    private val client = OkHttpClient()
    private val cache = LruCache<String, Bitmap>(32)

    fun cached(url: String): Bitmap? = cache.get(url)

    suspend fun load(url: String): Bitmap? {
        cache.get(url)?.let { return it }
        val bmp = withContext(Dispatchers.IO) {
            runCatching {
                val full = if (url.startsWith("/")) HwpApp.instance.prefs.serverUrl.removeSuffix("api/v1/").trimEnd('/') + url else url
                client.newCall(Request.Builder().url(full).build()).execute().use { r ->
                    if (!r.isSuccessful) null else r.body?.bytes()?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                }
            }.getOrNull()
        }
        if (bmp != null) cache.put(url, bmp)
        return bmp
    }
}

@Composable
fun RemoteAvatar(url: String?, name: String, size: Int = 48) {
    val bmp by produceState<Bitmap?>(initialValue = url?.let { AvatarLoader.cached(it) }, url) {
        value = if (url == null) null else AvatarLoader.load(url)
    }
    val b = bmp
    if (b == null) Avatar(name, size)
    else Image(b.asImageBitmap(), name, Modifier.size(size.dp).clip(CircleShape), contentScale = ContentScale.Crop)
}

private class AvatarBody(private val ctx: Context, private val uri: Uri, private val type: MediaType?, private val size: Long) : RequestBody() {
    override fun contentType(): MediaType? = type
    override fun contentLength(): Long = size
    override fun writeTo(sink: BufferedSink) {
        ctx.contentResolver.openInputStream(uri)?.use { sink.writeAll(it.source()) }
    }
}

/** Проверяет тип и размер файла и готовит multipart-часть; ошибки — IllegalArgumentException с русским текстом */
private suspend fun avatarPart(ctx: Context, uri: Uri): MultipartBody.Part {
    val meta = withContext(Dispatchers.IO) {
        var n = "avatar"
        var s = -1L
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (ni >= 0) n = c.getString(ni) ?: n
                val si = c.getColumnIndex(OpenableColumns.SIZE)
                if (si >= 0 && !c.isNull(si)) s = c.getLong(si)
            }
        }
        n to s
    }
    val mime = ctx.contentResolver.getType(uri) ?: "image/jpeg"
    if (mime !in listOf("image/jpeg", "image/png", "image/webp")) throw IllegalArgumentException("Допустимы JPEG, PNG и WebP (HEIC сначала сохраните как JPEG)")
    if (meta.second > 10L * 1024 * 1024) throw IllegalArgumentException("Фото не больше 10 МБ")
    return MultipartBody.Part.createFormData("file", meta.first, AvatarBody(ctx, uri, mime.toMediaTypeOrNull(), meta.second))
}

/**
 * Аватар с редактированием. load вернёт текущую ссылку, upload отправляет файл и возвращает новую, remove удаляет.
 * Ошибки сервера (например, роль «помощник» или лимит загрузок) показываются в диалоге.
 */
@Composable
fun EditableAvatar(
    name: String, size: Int, canEdit: Boolean,
    load: suspend () -> String?, upload: suspend (MultipartBody.Part) -> String?, remove: suspend () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf<String?>(null) }
    var dialog by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { url = runCatching { load() }.getOrNull() }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) scope.launch {
            busy = true; err = null
            try {
                url = upload(avatarPart(ctx, uri))
                dialog = false
            } catch (e: IllegalArgumentException) {
                err = e.message
            } catch (e: Exception) {
                err = e.userMessage()
            }
            busy = false
        }
    }
    Box(if (canEdit) Modifier.clickable { err = null; dialog = true } else Modifier) { RemoteAvatar(url, name, size) }
    if (dialog) {
        AlertDialog(
            onDismissRequest = { if (!busy) dialog = false },
            title = { Text("Фото") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("JPEG, PNG или WebP до 10 МБ. Сервер обрежет фото до квадрата.", style = MaterialTheme.typography.bodySmall)
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = { Button(enabled = !busy, onClick = { picker.launch("image/*") }) { Text("Выбрать фото") } },
            dismissButton = {
                Row {
                    if (url != null) TextButton(enabled = !busy, onClick = {
                        scope.launch {
                            busy = true; err = null
                            try { remove(); url = null; dialog = false } catch (e: Exception) { err = e.userMessage() }
                            busy = false
                        }
                    }) { Text("Удалить", color = Danger) }
                    TextButton(enabled = !busy, onClick = { dialog = false }) { Text("Закрыть") }
                }
            },
        )
    }
}
