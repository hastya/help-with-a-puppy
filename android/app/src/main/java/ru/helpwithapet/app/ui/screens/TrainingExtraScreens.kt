package ru.helpwithapet.app.ui.screens

import android.content.Context
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink
import okio.source
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.5). ДЛЯ РАЗРАБОТЧИКА: дополнительные экраны «Дрессировки». Открываются из TrainingScreen (CareScreens.kt)
 * кнопками «История занятий» и «Мои навыки» (без отдельных маршрутов, «Назад» возвращает к плану). Маршруты сервера: training.controller.ts, GET pets/:id/training/sessions.
 *  - История занятий (последние 100): карточка занятия, отмена (необязательная причина; прогресс навыка пересчитывает сервер),
 *    файлы занятия: до 10 фото (JPEG/PNG/WebP до 10 МБ) и 1 видео (до 100 МБ и 3 минут). Файл читается потоком, в память целиком не загружается.
 *    ВАЖНО: видео НЕ сжимается на устройстве (сервер его не перекодирует), поэтому крупные ролики могут не пройти по лимиту 100 МБ — сжатие до 720p
 *    (например, Media3 Transformer) пока не реализовано. Сервер подтверждает длительность через ffprobe (если установлен), иначе берёт durationSec из приложения.
 *  - Свои навыки: создание, правка, удаление (нельзя, если навык уже в плане или занятиях), добавление в план питомца. Ссылка на видео — только Rutube или VK;
 *    в приложении ссылка показывается текстом, встроенного плеера нет.
 */
private val MAX_PHOTO_BYTES = 10L * 1024 * 1024
private val MAX_VIDEO_BYTES = 100L * 1024 * 1024
private const val MAX_VIDEO_SEC = 180

private val SessionDto.whenIso: String? get() = startedAt ?: createdAt

@Composable
fun SessionsScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    var selected by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableStateOf(0) }
    val list = rememberLoad(petId, tick) { app.api.sessions(petId) }
    val tr = rememberLoad(petId) { app.api.training(petId) }
    BackHandler(selected != null) { selected = null }
    val sel = selected
    if (sel != null) {
        SessionDetailScreen(petId, sel, onBack = { selected = null }, onChanged = { tick++ })
        return
    }
    val names = tr.data?.plan?.items?.associate { it.skill.id to it.skill.nameRu } ?: emptyMap()
    Scaffold(topBar = { TopBar("История занятий", onBack) }) { p ->
        LoadBox(list) { items ->
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (items.isEmpty()) EmptyView("Занятий пока нет")
                items.forEach { s ->
                    val cancelled = s.status == "cancelled" || s.cancelledAt != null
                    Card(Modifier.fillMaxWidth().clickable { selected = s.id }) {
                        Column(Modifier.padding(12.dp)) {
                            Text((s.skillId?.let { names[it] } ?: "Занятие"), fontWeight = FontWeight.Medium)
                            Text(
                                listOfNotNull(s.whenIso?.let { fmtDateTime(it) }, "${s.durationMin} мин", "успешность ${s.successLevel} из 5").joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                            )
                            if (cancelled) Text("отменено", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
        }
    }
}

private class UriBody(private val ctx: Context, private val uri: Uri, private val type: MediaType?, private val size: Long) : RequestBody() {
    override fun contentType(): MediaType? = type
    override fun contentLength(): Long = size
    override fun writeTo(sink: BufferedSink) {
        ctx.contentResolver.openInputStream(uri)?.use { sink.writeAll(it.source()) }
    }
}

/** Читает имя/размер/длительность, проверяет лимиты и отправляет файл; ошибки лимитов — IllegalArgumentException с русским текстом */
private suspend fun sendMedia(ctx: Context, petId: String, sid: String, uri: Uri, video: Boolean) {
    val meta = withContext(Dispatchers.IO) {
        var name = if (video) "video" else "photo"
        var size = -1L
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (ni >= 0) name = c.getString(ni) ?: name
                val si = c.getColumnIndex(OpenableColumns.SIZE)
                if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
            }
        }
        var dur: Int? = null
        if (video) {
            val r = MediaMetadataRetriever()
            try {
                r.setDataSource(ctx, uri)
                dur = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.let { ((it + 999) / 1000).toInt() }
            } catch (_: Exception) {
            } finally {
                r.release()
            }
        }
        Triple(name, size, dur)
    }
    val (name, size, dur) = meta
    if (video && size > MAX_VIDEO_BYTES) throw IllegalArgumentException("Видео не больше 100 МБ")
    if (video && dur != null && dur > MAX_VIDEO_SEC) throw IllegalArgumentException("Видео не длиннее 3 минут")
    if (!video && size > MAX_PHOTO_BYTES) throw IllegalArgumentException("Фото не больше 10 МБ")
    val mime = ctx.contentResolver.getType(uri) ?: if (video) "video/mp4" else "image/jpeg"
    val part = MultipartBody.Part.createFormData("file", name, UriBody(ctx, uri, mime.toMediaTypeOrNull(), size))
    val durBody = dur?.toString()?.toRequestBody("text/plain".toMediaTypeOrNull())
    HwpApp.instance.api.addSessionMedia(petId, sid, part, durBody)
}

@Composable
private fun SessionDetailScreen(petId: String, sid: String, onBack: () -> Unit, onChanged: () -> Unit) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val st = rememberLoad(petId, sid) { app.api.session(petId, sid) }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var cancelDialog by remember { mutableStateOf(false) }
    var deleteMedia by remember { mutableStateOf<MediaDto?>(null) }
    fun upload(uri: Uri, video: Boolean) {
        scope.launch {
            busy = true; err = null
            try {
                sendMedia(ctx, petId, sid, uri, video)
                st.reload(); onChanged()
            } catch (e: IllegalArgumentException) {
                err = e.message
            } catch (e: Exception) {
                err = e.userMessage()
            }
            busy = false
        }
    }
    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> if (uri != null) upload(uri, false) }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> if (uri != null) upload(uri, true) }
    Scaffold(topBar = { TopBar("Занятие", onBack) }) { p ->
        LoadBox(st) { s ->
            val cancelled = s.status == "cancelled" || s.cancelledAt != null
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SectionCard("Данные") {
                    (s.startedAt ?: s.createdAt)?.let { KV("Начало", fmtDateTime(it)) }
                    KV("Длительность", "${s.durationMin} мин")
                    KV("Успешность", "${s.successLevel} из 5")
                    s.locationTag?.let { KV("Место", it) }
                    s.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    if (cancelled) Text("Занятие отменено и не учитывается в прогрессе", color = MaterialTheme.colorScheme.error)
                }
                SectionCard("Файлы (${s.media.size})") {
                    if (s.media.isEmpty()) Text("Файлов нет", style = MaterialTheme.typography.bodySmall)
                    s.media.forEach { m ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(if (m.kind == "video") "Видео" else "Фото", fontWeight = FontWeight.Medium)
                                Text(
                                    listOfNotNull(m.fileName.takeIf { it.isNotBlank() }, "${m.sizeBytes / 1024} КБ", m.durationSec?.let { "$it с" }).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall,
                                )
                            }
                            TextButton(onClick = {
                                val full = if (m.url.startsWith("/")) app.prefs.serverUrl.removeSuffix("api/v1/").trimEnd('/') + m.url else m.url
                                runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(full))) }
                            }) { Text("Открыть") }
                            TextButton(onClick = { deleteMedia = m }) { Text("Удалить", color = Danger) }
                        }
                    }
                    if (!cancelled) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(enabled = !busy, onClick = { photoPicker.launch("image/*") }) { Text("Добавить фото") }
                            OutlinedButton(enabled = !busy, onClick = { videoPicker.launch("video/*") }) { Text("Добавить видео") }
                        }
                        Text("До 10 фото (JPEG, PNG, WebP, до 10 МБ) и одно видео (до 3 минут и 100 МБ).", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                }
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (!cancelled) OutlinedButton(onClick = { cancelDialog = true }, modifier = Modifier.fillMaxWidth()) { Text("Отменить занятие", color = Danger) }
            }
        }
    }
    if (cancelDialog) {
        var reason by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { cancelDialog = false },
            title = { Text("Отменить занятие?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Прогресс навыка будет пересчитан без этого занятия.")
                    OutlinedTextField(reason, { reason = it.take(200) }, label = { Text("Причина (необязательно)") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        err = null
                        try { app.api.cancelSession(petId, sid, CancelReq(reason.trim().ifBlank { null })); cancelDialog = false; st.reload(); onChanged() } catch (e: Exception) { err = e.userMessage(); cancelDialog = false }
                    }
                }) { Text("Отменить занятие") }
            },
            dismissButton = { TextButton(onClick = { cancelDialog = false }) { Text("Не отменять") } },
        )
    }
    deleteMedia?.let { m ->
        Confirm("Удалить файл?", "Файл будет удалён, место в хранилище освободится.", "Удалить", { deleteMedia = null }) {
            scope.launch {
                try { app.api.deleteSessionMedia(petId, sid, m.id); deleteMedia = null; st.reload(); onChanged() } catch (e: Exception) { err = e.userMessage(); deleteMedia = null }
            }
        }
    }
}

@Composable
fun CustomSkillsScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    var tick by remember { mutableStateOf(0) }
    val list = rememberLoad(tick) { app.api.customSkills() }
    var editing by remember { mutableStateOf<CustomSkillDto?>(null) }
    var creating by remember { mutableStateOf(false) }
    var toPlan by remember { mutableStateOf<CustomSkillDto?>(null) }
    var delete by remember { mutableStateOf<CustomSkillDto?>(null) }
    var msg by remember { mutableStateOf<String?>(null) }
    Scaffold(topBar = { TopBar("Мои навыки", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { creating = true }, modifier = Modifier.fillMaxWidth()) { Text("Новый навык».replace("»", "")) }
            msg?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            LoadBox(list) { items ->
                if (items.isEmpty()) EmptyView("Своих навыков пока нет (до 50)")
                else Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items.forEach { s ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp)) {
                                Text(s.nameRu, fontWeight = FontWeight.Medium)
                                s.descriptionRu?.let { Text(it, maxLines = 2, style = MaterialTheme.typography.bodySmall) }
                                if (s.stepsRu.isNotEmpty()) Text("Шагов: ${s.stepsRu.size}", style = MaterialTheme.typography.bodySmall)
                                s.videoUrl?.let { Text("Видео: $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
                                Row {
                                    TextButton(onClick = { toPlan = s }) { Text("В план") }
                                    TextButton(onClick = { editing = s }) { Text("Правка") }
                                    TextButton(onClick = { delete = s }) { Text("Удалить", color = Danger) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (creating) SkillDialog(null, { creating = false }) { creating = false; tick++ }
    editing?.let { s -> SkillDialog(s, { editing = null }) { editing = null; tick++ } }
    toPlan?.let { s -> AddToPlanDialog(petId, s, { toPlan = null }) { text -> toPlan = null; msg = text } }
    delete?.let { s ->
        Confirm("Удалить навык?", "Навык «${s.nameRu}» будет удалён. Если он уже в плане или занятиях, сервер не даст его удалить.", "Удалить", { delete = null }) {
            scope.launch {
                try { app.api.deleteCustomSkill(s.id); msg = "Навык удалён" } catch (e: Exception) { msg = e.userMessage() }
                delete = null; tick++
            }
        }
    }
}

@Composable
private fun SkillDialog(initial: CustomSkillDto?, onDismiss: () -> Unit, onSaved: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(initial?.nameRu ?: "") }
    var desc by remember { mutableStateOf(initial?.descriptionRu ?: "") }
    var steps by remember { mutableStateOf(initial?.stepsRu?.joinToString("\n") ?: "") }
    var url by remember { mutableStateOf(initial?.videoUrl ?: "") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (initial == null) "Новый навык" else "Правка навыка") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Название (2–60 символов)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(desc, { desc = it }, label = { Text("Описание") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(steps, { steps = it }, label = { Text("Шаги (по одному в строке, до 10)") }, minLines = 3, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(url, { url = it }, label = { Text("Ссылка на видео (Rutube или VK)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(enabled = !busy && name.isNotBlank(), onClick = {
                scope.launch {
                    busy = true; err = null
                    val req = CustomSkillReq(name.trim(), desc.trim().ifBlank { null }, steps.lines().map { it.trim() }.filter { it.isNotEmpty() }, url.trim().ifBlank { null })
                    try {
                        val api = HwpApp.instance.api
                        if (initial == null) api.createCustomSkill(req) else api.updateCustomSkill(initial.id, req)
                        onSaved()
                    } catch (e: Exception) { err = e.userMessage(); busy = false }
                }
            }) { Text("Сохранить") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Отмена") } },
    )
}

@Composable
private fun AddToPlanDialog(petId: String, skill: CustomSkillDto, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val scope = rememberCoroutineScope()
    var week by remember { mutableStateOf("1") }
    var reps by remember { mutableStateOf("10") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("В план: ${skill.nameRu}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(week, { week = it.filter(Char::isDigit) }, label = { Text("Неделя (1–52)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(reps, { reps = it.filter(Char::isDigit) }, label = { Text("Цель, повторов (1–200)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(enabled = !busy, onClick = {
                scope.launch {
                    busy = true; err = null
                    try { HwpApp.instance.api.addPlanItem(petId, AddPlanItemReq(skill.id, week.toIntOrNull(), reps.toIntOrNull())); onDone("Навык «${skill.nameRu}» добавлен в план") } catch (e: Exception) { err = e.userMessage(); busy = false }
                }
            }) { Text("Добавить") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Отмена") } },
    )
}
