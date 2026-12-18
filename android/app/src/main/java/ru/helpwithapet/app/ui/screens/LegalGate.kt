package ru.helpwithapet.app.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.notify.PollWorker
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА: повторное подтверждение соглашений.
 * Вызывается из AppNav (MainActivity.kt) на главных вкладках. Запрашивает GET /me/consents/required; если есть неподтверждённые
 * версии оферты/политики, показывает диалог, который нельзя закрыть без решения: «Принять» (PDF открывается в браузере/просмотрщике)
 * или «Не согласен» → «Выйти» или «Удалить аккаунт» (так же, как в SettingsScreen: сброс «доверенного устройства» и сессии).
 * При ошибке запроса required (нет сети) диалог не показывается — работа приложения не блокируется.
 */
@Composable
fun LegalGate() {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<LegalDoc>>(emptyList()) }
    var agree by remember { mutableStateOf(false) }
    var decline by remember { mutableStateOf(false) }
    var word by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { runCatching { app.api.consentsRequired().items }.onSuccess { items = it } }
    if (items.isEmpty()) return

    fun open(d: LegalDoc) {
        val base = app.prefs.serverUrl.removeSuffix("api/v1/")
        val url = d.fileUrl?.let { base + it.removePrefix("/") } ?: (base + d.type)
        runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }
    fun endSession() {
        PollWorker.cancel(ctx); app.prefs.clearTrust(); app.prefs.clearSession(); app.loggedOut.value++
    }

    if (!decline) {
        AlertDialog(
            onDismissRequest = {},
            title = { Text("Обновлены документы") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Опубликованы новые версии документов. Чтобы продолжить, ознакомьтесь и подтвердите их.")
                    items.forEach { d -> TextButton(onClick = { open(d) }) { Text("${d.titleRu} · версия ${d.versionLabel}") } }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(agree, { agree = it })
                        Text("Я ознакомился с документами и принимаю их", Modifier.weight(1f))
                    }
                    err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                Button(enabled = agree && !busy, onClick = {
                    scope.launch {
                        busy = true; err = null
                        try { items = app.api.acceptConsents(LegalAcceptReq(items.map { it.type })).items; agree = false }
                        catch (e: Exception) { err = e.userMessage() }
                        busy = false
                    }
                }) { Text("Принять") }
            },
            dismissButton = { TextButton(enabled = !busy, onClick = { decline = true; err = null }) { Text("Не согласен") } },
        )
    } else {
        AlertDialog(
            onDismissRequest = {},
            title = { Text("Без согласия продолжить нельзя") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Вы можете выйти из аккаунта и вернуться позже или запросить удаление. Удаление выполняется через 30 дней; если войдёте раньше — удаление отменится. Для удаления введите УДАЛИТЬ.")
                    OutlinedTextField(word, { word = it }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        TextButton(enabled = !busy, onClick = { decline = false; word = ""; err = null }) { Text("Назад") }
                        TextButton(enabled = !busy, onClick = {
                            scope.launch {
                                busy = true
                                runCatching { app.prefs.trustToken?.let { app.api.untrust(it.substringBefore('.')) } }
                                runCatching { app.prefs.refreshToken?.let { app.api.logout(RefreshReq(it)) } }
                                endSession()
                            }
                        }) { Text("Выйти") }
                    }
                }
            },
            confirmButton = {
                Button(enabled = word.trim() == "УДАЛИТЬ" && !busy, colors = ButtonDefaults.buttonColors(containerColor = Danger), onClick = {
                    scope.launch {
                        busy = true; err = null
                        try { app.api.requestDeletion(DeleteReq(word.trim())); endSession() }
                        catch (e: Exception) { err = e.userMessage(); busy = false }
                    }
                }) { Text("Удалить аккаунт") }
            },
        )
    }
}
