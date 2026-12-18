package ru.helpwithapet.app.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.ui.components.*

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.3). ДЛЯ РАЗРАБОТЧИКА: раздел «Поддержка» (маршрут Routes.SUPPORT; прежний SupportScreen из MoreScreens.kt заменён этим).
 * Список обращений (активные / архив), карточка с ответом и историей событий, правка (пока нет ответа), архив (только с ответом или закрытые),
 * новое обращение. Маршруты: me-support.controller.ts. Карточка открывается внутри экрана (без отдельного маршрута), «Назад» закрывает карточку.
 */
@Composable
fun SupportScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    var selected by remember { mutableStateOf<String?>(null) }
    var archived by remember { mutableStateOf(false) }
    var creating by remember { mutableStateOf(false) }
    var tick by remember { mutableStateOf(0) }
    BackHandler(selected != null) { selected = null }

    val sel = selected
    if (sel != null) {
        TicketDetailScreen(sel, onBack = { selected = null }, onChanged = { tick++ })
        return
    }
    val list = rememberLoad(archived, tick) { app.api.tickets(archived) }
    Scaffold(topBar = { TopBar("Поддержка", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { creating = true }, modifier = Modifier.fillMaxWidth()) { Text("Новое обращение") }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(!archived, { archived = false }, { Text("Активные") })
                FilterChip(archived, { archived = true }, { Text("Архив") })
            }
            LoadBox(list) { items ->
                if (items.isEmpty()) EmptyView(if (archived) "Архив пуст" else "Обращений пока нет")
                else Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items.forEach { t ->
                        Card(Modifier.fillMaxWidth().clickable { selected = t.id }) {
                            Column(Modifier.padding(12.dp)) {
                                Text(t.subject, fontWeight = FontWeight.Bold)
                                Text(t.message, maxLines = 2, style = MaterialTheme.typography.bodyMedium)
                                Text("${fmtDateTime(t.createdAt)} · ${if (t.answered) "есть ответ" else "ожидает ответа"}", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
    }
    if (creating) TicketFormDialog("Новое обращение", "", "", "Отправить", { creating = false }, { s, m -> app.api.createTicket(TicketCreate(s, m)) }) { creating = false; tick++ }
}

@Composable
private fun TicketDetailScreen(id: String, onBack: () -> Unit, onChanged: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    val st = rememberLoad(id) { app.api.ticket(id) }
    var edit by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    Scaffold(topBar = { TopBar("Обращение", onBack) }) { p ->
        LoadBox(st) { t ->
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(t.subject, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(t.message)
                Text("Создано ${fmtDateTime(t.createdAt)}" + (t.editedAt?.let { " · изменено ${fmtDateTime(it)}" } ?: ""), style = MaterialTheme.typography.bodySmall)
                t.reply?.let { r ->
                    SectionCard("Ответ поддержки") { Text(r); t.repliedAt?.let { Text(fmtDateTime(it), style = MaterialTheme.typography.bodySmall) } }
                }
                if (t.events.isNotEmpty()) SectionCard("История") {
                    t.events.forEach { e -> Text("${fmtDateTime(e.createdAt)} · ${eventText(e)}", style = MaterialTheme.typography.bodySmall) }
                }
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (t.canEdit) OutlinedButton(onClick = { edit = true }) { Text("Изменить") }
                    if (t.archived || t.answered) OutlinedButton(onClick = {
                        scope.launch {
                            err = null
                            try { app.api.archiveTicket(t.id, ArchiveReq(!t.archived)); onChanged(); st.reload() } catch (e: Exception) { err = e.userMessage() }
                        }
                    }) { Text(if (t.archived) "Из архива" else "В архив") }
                }
                if (edit) TicketFormDialog("Изменить обращение", t.subject, t.message, "Сохранить", { edit = false }, { s, m -> app.api.editTicket(t.id, TicketEdit(s, m)) }) { edit = false; onChanged(); st.reload() }
            }
        }
    }
}

private fun eventText(e: TicketEvent): String {
    val who = if (e.actor == "support") "Поддержка" else "Вы"
    val what = when (e.action) {
        "created" -> "обращение создано"
        "edited" -> "текст изменён"
        "archived" -> "перенесено в архив"
        "unarchived" -> "возвращено из архива"
        else -> e.action + (e.toStatus?.let { " (статус: $it)" } ?: "")
    }
    return "$who: $what"
}

@Composable
private fun TicketFormDialog(title: String, subject0: String, message0: String, okText: String, onDismiss: () -> Unit, save: suspend (String, String) -> Unit, onSaved: () -> Unit) {
    val scope = rememberCoroutineScope()
    var subject by remember { mutableStateOf(subject0) }
    var message by remember { mutableStateOf(message0) }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(subject, { subject = it }, label = { Text("Тема") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(message, { message = it }, label = { Text("Сообщение") }, minLines = 4, modifier = Modifier.fillMaxWidth())
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(enabled = !busy && subject.isNotBlank() && message.trim().length >= 5, onClick = {
                scope.launch {
                    busy = true; err = null
                    try { save(subject.trim(), message.trim()); onSaved() } catch (e: Exception) { err = e.userMessage(); busy = false }
                }
            }) { Text(okText) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Отмена") } },
    )
}
