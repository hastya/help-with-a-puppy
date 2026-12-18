package ru.helpwithapet.app.ui.screens

import android.content.Intent
import android.net.Uri
import android.provider.Settings as AndroidSettings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import ru.helpwithapet.app.BuildConfig
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.Routes
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.notify.PollWorker
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger
import ru.helpwithapet.app.ui.theme.Warning

/**
 * M-70 Отчётность: вес, соблюдение курса, прививки, дрессировка, расходы и rule-based инсайты.
 * v0.2.0 (этап 4.6): в карточке «Расходы за период» появилась кнопка «Учёт расходов» (ExpensesScreen в ExpensesScreens.kt, открывается
 * внутри этого экрана, «Назад» возвращает к отчёту и обновляет его); текст «учёт расходов доступен в веб-кабинете» убран.
 */
@Composable
fun ReportsScreen(nav: NavHostController) {
    val app = HwpApp.instance
    val pets = rememberLoad { app.api.pets() }
    var petId by remember { mutableStateOf(app.prefs.activePetId) }
    var period by remember { mutableStateOf("month") }
    val rep = rememberLoad(petId, period) { petId?.let { app.api.report(it, period) } }
    LaunchedEffect(pets.data) { if (petId == null) petId = pets.data?.firstOrNull()?.id }
    var sub by remember { mutableStateOf<String?>(null) }
    BackHandler(sub != null) { sub = null }
    if (sub == "expenses") { ExpensesScreen { sub = null; rep.reload() }; return }
    Scaffold(topBar = { TopBar("Отчётность") }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { pets.data?.forEach { pt -> FilterChip(pt.id == petId, { petId = pt.id; app.prefs.activePetId = pt.id }, { Text(pt.name) }) } }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { listOf("week" to "Неделя", "month" to "Месяц", "quarter" to "Квартал", "year" to "Год").forEach { (k, v) -> FilterChip(period == k, { period = k }, { Text(v) }) } }
            if (petId == null) { EmptyView("Добавьте питомца"); return@Column }
            val r = rep.data
            if (r == null) { if (rep.error != null) ErrorView(rep.error, rep.reload) else LinearProgressIndicator(Modifier.fillMaxWidth()); return@Column }
            if (r.insights.isNotEmpty()) SectionCard("Подсказки") {
                r.insights.forEach { i ->
                    val c = when (i.severity) { "critical" -> Danger; "warning" -> Warning; else -> MaterialTheme.colorScheme.secondary }
                    Row(Modifier.clickable { i.deeplink?.let { nav.context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it)).setPackage(nav.context.packageName)) } }) {
                        Text("●  ", color = c); Text(i.text)
                    }
                }
                if (r.insights.any { it.medical }) MedDisclaimer()
            }
            r.weight?.let { w -> SectionCard("Вес") { WeightChart(w, Modifier.fillMaxWidth().height(180.dp)); Text("Статус: ${zoneText(w.status?.zone)}") } }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Stat("Соблюдение курса", r.medicationAdherence.pct?.let { "$it%" } ?: "—", Modifier.weight(1f))
                Stat("Прививки", r.vaccinationCoverage.pct?.let { "$it%" } ?: "—", Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Stat("Навыки освоено", "${r.training.progressPct}%", Modifier.weight(1f))
                Stat("Тренировок", "${r.training.sessions} · ${r.training.totalMinutes} мин", Modifier.weight(1f))
            }
            SectionCard("Расходы за период") {
                if (r.expenses.isEmpty()) Text("Расходов нет.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                val total = r.expenses.sumOf { it.total ?: 0.0 }
                r.expenses.forEach { e ->
                    val c = runCatching { Color(android.graphics.Color.parseColor(e.colorHex ?: "#888888")) }.getOrDefault(Color.Gray)
                    Row(verticalAlignment = Alignment.CenterVertically) { Text("●  ", color = c); Text(e.nameRu ?: "", Modifier.weight(1f)); Text("${(e.total ?: 0.0).toInt()} ₽") }
                    LinearProgressIndicator(progress = { if (total > 0) ((e.total ?: 0.0) / total).toFloat() else 0f }, Modifier.fillMaxWidth(), color = c)
                }
                OutlinedButton(onClick = { sub = "expenses" }) { Text("Учёт расходов") }
            }
        }
    }
}

@Composable
private fun Stat(label: String, value: String, modifier: Modifier) {
    Card(modifier) { Column(Modifier.padding(12.dp)) { Text(label, style = MaterialTheme.typography.bodySmall); Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold) } }
}

/**
 * M-80 Настройки: профиль, тема, тихие часы, согласия, каналы уведомлений, сервер, выход, удаление аккаунта.
 * v0.2.0 (этап 4.1): кнопка «Выйти» и удаление аккаунта сбрасывают «доверенное устройство» (на сервере и локально),
 * чтобы следующий вход на этом устройстве снова требовал код из письма.
 * v0.2.0 (этап 4.3): под карточкой «Профиль» добавлена карточка «Контакты» (ContactsCard.kt); прежний SupportScreen перенесён
 * в SupportScreens.kt (список, архив, история, правка).
 * v0.2.0 (этап 4.6): добавлена карточка «Безопасность» с кнопкой «Доверенные устройства» (TrustedDevicesScreen в ExpensesScreens.kt,
 * открывается внутри настроек, «Назад» возвращает к настройкам).
 * v0.2.0 (этап 4.7): в карточке «Профиль» добавлено фото пользователя (EditableAvatar в AvatarViews.kt): нажатие — «Выбрать фото / Удалить».
 */
@Composable
fun SettingsScreen(nav: NavHostController, onTheme: (String) -> Unit) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val me = rememberLoad { app.api.me() }
    var s by remember { mutableStateOf<Settings?>(null) }
    LaunchedEffect(me.data) { s = me.data?.settings }
    val scope = rememberCoroutineScope()
    var confirmLogout by remember { mutableStateOf(false) }
    var delete by remember { mutableStateOf(false) }
    var sub by remember { mutableStateOf<String?>(null) }
    fun patch(k: String, v: Any) {
        val prim = when (v) { is Boolean -> JsonPrimitive(v); is String -> JsonPrimitive(v); else -> JsonPrimitive(v.toString()) }
        scope.launch { runCatching { s = app.api.updateSettings(mapOf(k to prim)) } }
    }
    BackHandler(sub != null) { sub = null }
    if (sub == "devices") { TrustedDevicesScreen { sub = null }; return }
    Scaffold(topBar = { TopBar("Настройки") }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            me.data?.let { m ->
                SectionCard("Профиль") {
                    EditableAvatar(
                        m.displayName ?: m.firstName ?: "?", 64, canEdit = true,
                        load = { app.api.meAvatar().avatarUrl },
                        upload = { app.api.setMyAvatar(it).avatarUrl },
                        remove = { app.api.deleteMyAvatar() },
                    )
                    KV("Имя", m.displayName ?: m.firstName); KV("E-mail", m.email); Text("Изменить ФИО и регион можно в веб-кабинете", style = MaterialTheme.typography.bodySmall)
                }
            }
            ContactsCard()
            SectionCard("Оформление") {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("system" to "Как в системе", "light" to "Светлая", "dark" to "Тёмная").forEach { (k, v) -> FilterChip(app.prefs.themeMode == k, { onTheme(k); patch("theme", k) }, { Text(v) }) }
                }
            }
            s?.let { st ->
                SectionCard("Уведомления") {
                    SwitchRow("Push-уведомления", st.pushEnabled) { patch("pushEnabled", it) }
                    SwitchRow("Тихие часы ${st.quietHoursStart}–${st.quietHoursEnd}", st.quietHoursEnabled) { patch("quietHoursEnabled", it) }
                    Text("Критичные напоминания о лекарствах приходят и в тихие часы.", style = MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick = {
                        ctx.startActivity(Intent(AndroidSettings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(AndroidSettings.EXTRA_APP_PACKAGE, ctx.packageName))
                    }) { Text("Каналы уведомлений Android") }
                    TextButton(onClick = { PollWorker.runNow(ctx); nav.navigate(Routes.NOTIFICATIONS) }) { Text("Центр уведомлений") }
                }
                SectionCard("Согласия") {
                    SwitchRow("Советы и новости (маркетинг)", st.marketingPushOptIn) { patch("marketingPushOptIn", it) }
                    SwitchRow("Обезличенная аналитика", st.analyticsOptIn) { patch("analyticsOptIn", it) }
                }
            }
            SectionCard("Безопасность") {
                TextButton(onClick = { sub = "devices" }) { Text("Доверенные устройства") }
            }
            SectionCard("Помощь") {
                TextButton(onClick = { nav.navigate(Routes.SUPPORT) }) { Text("Обращения в поддержку") }
                TextButton(onClick = { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(app.prefs.serverUrl.removeSuffix("api/v1/") + "privacy"))) }) { Text("Политика конфиденциальности") }
                Text("Версия ${BuildConfig.VERSION_NAME} (${BuildConfig.STORE}) · сервер ${app.prefs.serverUrl.removeSuffix("api/v1/")}", style = MaterialTheme.typography.bodySmall)
            }
            OutlinedButton(onClick = { confirmLogout = true }, Modifier.fillMaxWidth()) { Text("Выйти") }
            TextButton(onClick = { delete = true }, Modifier.fillMaxWidth()) { Text("Удалить аккаунт", color = Danger) }
        }
    }
    if (confirmLogout) Confirm("Выйти из аккаунта?", "Напоминания на этом устройстве будут отключены.", "Выйти", { confirmLogout = false }) {
        scope.launch {
            runCatching { app.prefs.trustToken?.let { app.api.untrust(it.substringBefore('.')) } }
            runCatching { app.prefs.refreshToken?.let { app.api.logout(RefreshReq(it)) } }
            PollWorker.cancel(ctx); app.prefs.clearTrust(); app.prefs.clearSession(); app.loggedOut.value++
        }
    }
    if (delete) {
        var word by remember { mutableStateOf("") }
        var err by remember { mutableStateOf<String?>(null) }
        AlertDialog(onDismissRequest = { delete = false }, title = { Text("Удаление аккаунта") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Аккаунт и все данные питомцев будут удалены через 30 дней. В этот период можно отменить удаление, войдя в приложение. Введите УДАЛИТЬ для подтверждения.")
                OutlinedTextField(word, { word = it }, singleLine = true)
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        }, confirmButton = {
            Button(colors = ButtonDefaults.buttonColors(containerColor = Danger), onClick = {
                scope.launch {
                    try { app.api.requestDeletion(DeleteReq(word.trim())); PollWorker.cancel(ctx); app.prefs.clearTrust(); app.prefs.clearSession(); app.loggedOut.value++ } catch (e: Exception) { err = e.userMessage() }
                }
            }) { Text("Удалить") }
        }, dismissButton = { TextButton(onClick = { delete = false }) { Text("Отмена") } })
    }
}

@Composable
fun SwitchRow(text: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) { Text(text, Modifier.weight(1f)); Switch(checked, onChange) }
}

/** M-85 Центр уведомлений (все push и напоминания сервера; при открытии отмечаются прочитанными) */
@Composable
fun NotificationsScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    val inbox = rememberLoad { app.api.notifications(null, 100) }
    LaunchedEffect(inbox.data) {
        inbox.data?.items?.filter { it.readAt == null }?.map { it.id }?.takeIf { it.isNotEmpty() }?.let { runCatching { app.api.ack(AckReq(it, read = true)) } }
    }
    Scaffold(topBar = { TopBar("Уведомления", onBack) }) { p ->
        LoadBox(inbox) { d ->
            if (d.items.isEmpty()) EmptyView("Уведомлений пока нет")
            else LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(d.items, key = { it.id }) { n ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp)) {
                            Row { Text(n.title, fontWeight = if (n.readAt == null) FontWeight.Bold else FontWeight.Medium, modifier = Modifier.weight(1f)); Text(fmtDateTime(n.createdAt), style = MaterialTheme.typography.bodySmall) }
                            Text(n.body, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
    }
}
