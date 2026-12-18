package ru.helpwithapet.app.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.3). ДЛЯ РАЗРАБОТЧИКА: карточка «Контакты» в настройках (SettingsScreen, MoreScreens.kt):
 * основной телефон и блок контактов (мессенджер, ник, телефон, почта, комментарий), не более 20. Маршруты: me-contacts.controller.ts.
 * Список мессенджеров приходит с сервера (справочник «Значения списков», group = messenger). Проверки формата делает сервер.
 */
@Composable
fun ContactsCard() {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    val st = rememberLoad { app.api.contacts() }
    var phoneDialog by remember { mutableStateOf(false) }
    var edit by remember { mutableStateOf<UserContactDto?>(null) }
    var adding by remember { mutableStateOf(false) }
    var delete by remember { mutableStateOf<UserContactDto?>(null) }
    val d = st.data
    SectionCard("Контакты") {
        if (d == null) {
            if (st.error != null) ErrorView(st.error, st.reload) else LinearProgressIndicator(Modifier.fillMaxWidth())
        } else {
            KV("Основной телефон", d.phoneMain ?: "не указан")
            TextButton(onClick = { phoneDialog = true }) { Text("Изменить телефон") }
            if (d.contacts.isEmpty()) Text("Дополнительных контактов нет", style = MaterialTheme.typography.bodySmall)
            d.contacts.forEach { c ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        val messenger = c.messenger?.let { code -> d.messengers.firstOrNull { it.code == code }?.nameRu?.ifBlank { code } ?: code }
                        Text(listOfNotNull(messenger, c.nick, c.phone, c.email).joinToString(" · ").ifBlank { "Контакт" })
                        c.comment?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    }
                    TextButton(onClick = { edit = c }) { Text("Правка") }
                    TextButton(onClick = { delete = c }) { Text("Удалить", color = Danger) }
                }
            }
            OutlinedButton(onClick = { adding = true }) { Text("Добавить контакт") }
        }
    }
    if (d != null) {
        if (phoneDialog) PhoneDialog(d.phoneMain, { phoneDialog = false }) { phoneDialog = false; st.reload() }
        if (adding) ContactDialog(null, d.messengers, { adding = false }) { adding = false; st.reload() }
        edit?.let { c -> ContactDialog(c, d.messengers, { edit = null }) { edit = null; st.reload() } }
        delete?.let { c ->
            Confirm("Удалить контакт?", "Контакт будет удалён без возможности восстановления.", "Удалить", { delete = null }) {
                scope.launch { runCatching { app.api.deleteContact(c.id) }; delete = null; st.reload() }
            }
        }
    }
}

@Composable
private fun PhoneDialog(initial: String?, onDismiss: () -> Unit, onSaved: () -> Unit) {
    val scope = rememberCoroutineScope()
    var v by remember { mutableStateOf(initial ?: "") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Основной телефон") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(v, { v = it }, label = { Text("Формат +79001234567") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                Text("Пустое поле очистит номер.", style = MaterialTheme.typography.bodySmall)
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(enabled = !busy, onClick = {
                scope.launch {
                    busy = true; err = null
                    try { HwpApp.instance.api.setPhone(PhoneReq(v.trim().ifBlank { null })); onSaved() } catch (e: Exception) { err = e.userMessage(); busy = false }
                }
            }) { Text("Сохранить") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Отмена") } },
    )
}

@Composable
private fun ContactDialog(initial: UserContactDto?, messengers: List<Messenger>, onDismiss: () -> Unit, onSaved: () -> Unit) {
    val scope = rememberCoroutineScope()
    var messenger by remember { mutableStateOf(initial?.messenger) }
    var nick by remember { mutableStateOf(initial?.nick ?: "") }
    var phone by remember { mutableStateOf(initial?.phone ?: "") }
    var email by remember { mutableStateOf(initial?.email ?: "") }
    var comment by remember { mutableStateOf(initial?.comment ?: "") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (initial == null) "Новый контакт" else "Правка контакта") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (messengers.isNotEmpty()) {
                    Text("Мессенджер", style = MaterialTheme.typography.bodySmall)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(messenger == null, { messenger = null }, { Text("Нет") })
                        messengers.forEach { m -> FilterChip(messenger == m.code, { messenger = m.code }, { Text(m.nameRu.ifBlank { m.code }) }) }
                    }
                }
                OutlinedTextField(nick, { nick = it }, label = { Text("Ник") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(phone, { phone = it }, label = { Text("Телефон (+79001234567)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(email, { email = it }, label = { Text("Email") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(comment, { comment = it }, label = { Text("Комментарий") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(enabled = !busy, onClick = {
                scope.launch {
                    busy = true; err = null
                    val req = ContactReq(messenger, nick.trim().ifBlank { null }, phone.trim().ifBlank { null }, email.trim().ifBlank { null }, comment.trim().ifBlank { null })
                    try {
                        if (initial == null) HwpApp.instance.api.addContact(req) else HwpApp.instance.api.updateContact(initial.id, req)
                        onSaved()
                    } catch (e: Exception) { err = e.userMessage(); busy = false }
                }
            }) { Text("Сохранить") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Отмена") } },
    )
}
