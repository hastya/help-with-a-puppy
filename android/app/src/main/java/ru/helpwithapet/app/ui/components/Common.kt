package ru.helpwithapet.app.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ru.helpwithapet.app.data.userMessage
import ru.helpwithapet.app.ui.theme.Danger
import ru.helpwithapet.app.ui.theme.Ok
import ru.helpwithapet.app.ui.theme.Warning
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Состояние загрузки данных экрана. Упрощённая замена ViewModel для MVP:
 * данные грузятся при входе на экран и по reload() (pull-to-refresh, после сохранения).
 * TODO(рост проекта): вынести экраны в ViewModel + репозитории с кешем Room.
 */
class Load<T>(val data: T?, val error: String?, val loading: Boolean, val reload: () -> Unit)

@Composable
fun <T> rememberLoad(vararg keys: Any?, block: suspend () -> T): Load<T> {
    var version by remember { mutableIntStateOf(0) }
    var data by remember { mutableStateOf<T?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(*keys, version) {
        loading = true; error = null
        try { data = block() } catch (e: Exception) { if (e !is kotlinx.coroutines.CancellationException) error = e.userMessage() else throw e }
        loading = false
    }
    return Load(data, error, loading) { version++ }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TopBar(title: String, onBack: (() -> Unit)? = null, actions: @Composable () -> Unit = {}) {
    TopAppBar(
        title = { Text(title, maxLines = 1) },
        navigationIcon = { if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Назад") } },
        actions = { actions() },
    )
}

@Composable
fun <T> LoadBox(state: Load<T>, content: @Composable (T) -> Unit) {
    when {
        state.data != null -> content(state.data)
        state.error != null -> ErrorView(state.error, state.reload)
        else -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
    }
}

@Composable
fun ErrorView(msg: String, retry: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(msg, color = MaterialTheme.colorScheme.error)
        Spacer(Modifier.padding(8.dp))
        OutlinedButton(onClick = retry) { Text("Повторить") }
    }
}

@Composable
fun SectionCard(title: String? = null, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), elevation = CardDefaults.cardElevation(1.dp)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (title != null) Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                action?.invoke()
            }
            content()
        }
    }
}

@Composable
fun Chip(text: String, color: Color = MaterialTheme.colorScheme.secondary) {
    Surface(color = color.copy(alpha = 0.15f), shape = MaterialTheme.shapes.small) {
        Text(text, color = color, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
    }
}

@Composable
fun MedDisclaimer() {
    Surface(color = MaterialTheme.colorScheme.secondaryContainer, shape = MaterialTheme.shapes.small) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Info, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSecondaryContainer)
            Spacer(Modifier.width(8.dp))
            Text("Сервис не оказывает ветеринарные услуги и не заменяет очный осмотр.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSecondaryContainer)
        }
    }
}

@Composable
fun KV(k: String, v: String?) {
    Row(Modifier.fillMaxWidth()) {
        Text(k, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Text(v ?: "—", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun Confirm(title: String, text: String, confirm: String = "Да", onDismiss: () -> Unit, onConfirm: () -> Unit) {
    AlertDialog(onDismissRequest = onDismiss, title = { Text(title) }, text = { Text(text) },
        confirmButton = { Button(onClick = onConfirm) { Text(confirm) } }, dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } })
}

@Composable
fun EmptyView(text: String, action: (@Composable () -> Unit)? = null) {
    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant)
        action?.invoke()
    }
}

val ScreenPadding = PaddingValues(16.dp)

// ---------------------------------------------------------- форматирование
private val dFmt = DateTimeFormatter.ofPattern("dd.MM.yyyy")
private val tFmt = DateTimeFormatter.ofPattern("HH:mm")
private val dtFmt = DateTimeFormatter.ofPattern("dd.MM HH:mm")
fun fmtDate(s: String?): String = s?.let { runCatching { if (it.length <= 10) LocalDate.parse(it).format(dFmt) else OffsetDateTime.parse(it).atZoneSameInstant(ZoneId.systemDefault()).format(dFmt) }.getOrNull() } ?: "—"
fun fmtTime(s: String?): String = s?.let { runCatching { OffsetDateTime.parse(it).atZoneSameInstant(ZoneId.systemDefault()).format(tFmt) }.getOrNull() } ?: "—"
fun fmtDateTime(s: String?): String = s?.let { runCatching { OffsetDateTime.parse(it).atZoneSameInstant(ZoneId.systemDefault()).format(dtFmt) }.getOrNull() } ?: "—"
fun fmtKg(v: Double?) = v?.let { String.format(java.util.Locale("ru"), "%.1f кг", it) } ?: "—"
fun ageText(months: Int?): String {
    val m = months ?: return "—"
    return if (m < 12) "$m мес" else { val y = m / 12; val r = m % 12; "$y ${plural(y, "год", "года", "лет")}" + if (r > 0) " $r мес" else "" }
}
fun plural(n: Int, one: String, few: String, many: String): String {
    val a = n % 100; val b = n % 10
    return if (a in 11..14) many else when (b) { 1 -> one; in 2..4 -> few; else -> many }
}
val STAGE_RU = mapOf("puppy" to "Щенок", "adult" to "Взрослая", "senior" to "Пожилая")
val SIZE_RU = mapOf("small" to "Мелкая", "medium" to "Средняя", "large" to "Крупная", "giant" to "Гигантская")
val STATUS_RU = mapOf("done" to "Выполнено", "planned" to "Запланировано", "overdue" to "Просрочено", "skipped" to "Пропущено", "pending" to "Ожидает",
    "missed" to "Пропущено", "snoozed" to "Отложено", "active" to "Активен", "completed" to "Завершён", "cancelled" to "Отменён",
    "not_started" to "Не начат", "in_progress" to "В процессе", "learned" to "Освоен", "mastered" to "Закреплён")
@Composable fun statusColor(s: String): Color = when (s) {
    "done", "learned", "mastered", "completed", "ok", "green" -> Ok
    "overdue", "missed", "critical", "red", "obese", "critical_under" -> Danger
    "skipped", "snoozed", "warning", "yellow", "over", "under", "in_progress" -> Warning
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}
