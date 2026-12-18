package ru.helpwithapet.app.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.6). ДЛЯ РАЗРАБОТЧИКА:
 *  - ExpensesScreen: учёт расходов (раньше в приложении были только суммы по категориям в «Отчётности»): список с фильтрами
 *    (питомец, период), добавление, правка, удаление. Открывается из ReportsScreen (MoreScreens.kt) кнопкой «Учёт расходов».
 *    Маршруты: GET/POST/DELETE me/expenses (me.controller.ts), PATCH me/expenses/:eid (me-expenses.controller.ts). Сервер отдаёт до 500 записей. Сумма > 0 и ≤ 10 000 000,
 *    описание ≤ 200 символов, дата не в будущем (дата вводится текстом ГГГГ-ММ-ДД, встроенного выбора даты нет). Видимость расхода
 *    в приложении не меняется (новые расходы — «личные», как и на сервере по умолчанию).
 *  - TrustedDevicesScreen: устройства, для которых включён вход без кода (30 дней, скользящее окно), отзыв одного и всех. Открывается
 *    из SettingsScreen (MoreScreens.kt). Текущее устройство узнаётся по id из локального trustToken (часть до точки); при отзыве текущего
 *    устройства локальный токен тоже сбрасывается. Отзыв доверия НЕ завершает текущие сессии (поведение сервера).
 */
private val DATE_RE = Regex("""\d{4}-\d{2}-\d{2}""")

private fun dayStr(daysAgo: Int): String {
    val c = Calendar.getInstance()
    c.add(Calendar.DAY_OF_YEAR, -daysAgo)
    return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(c.time)
}

private fun money(v: Double?): String {
    val x = v ?: 0.0
    return (if (x % 1.0 == 0.0) x.toLong().toString() else String.format(Locale.US, "%.2f", x)) + " ₽"
}

@Composable
fun ExpensesScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    var petFilter by remember { mutableStateOf<String?>(null) }
    var period by remember { mutableStateOf(30) }
    var tick by remember { mutableStateOf(0) }
    val pets = rememberLoad { app.api.pets() }
    val cats = rememberLoad { app.api.expenseCategories() }
    val list = rememberLoad(petFilter, period, tick) { app.api.expenses(petFilter, if (period > 0) dayStr(period) else null) }
    var editing by remember { mutableStateOf<ExpenseDto?>(null) }
    var creating by remember { mutableStateOf(false) }
    var delete by remember { mutableStateOf<ExpenseDto?>(null) }
    var msg by remember { mutableStateOf<String?>(null) }
    Scaffold(topBar = { TopBar("Расходы", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(petFilter == null, { petFilter = null }, { Text("Все питомцы") })
                pets.data?.forEach { pt -> FilterChip(petFilter == pt.id, { petFilter = pt.id }, { Text(pt.name) }) }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(30 to "30 дней", 90 to "90 дней", 365 to "Год", 0 to "Всё время").forEach { (k, v) -> FilterChip(period == k, { period = k }, { Text(v) }) }
            }
            Button(enabled = cats.data != null, onClick = { creating = true }, modifier = Modifier.fillMaxWidth()) { Text("Добавить расход") }
            msg?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            LoadBox(list) { r ->
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp)) {
                            Text("Итого за период", style = MaterialTheme.typography.bodySmall)
                            Text(money(r.total), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                            Text("Записей: ${r.items.size}" + if (r.items.size >= 500) " (показаны последние 500)" else "", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    if (r.items.isEmpty()) EmptyView("Расходов за период нет")
                    r.items.forEach { e ->
                        Card(Modifier.fillMaxWidth().clickable { editing = e }) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(e.category?.nameRu ?: "Расход", fontWeight = FontWeight.Medium)
                                    e.title?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                                    Text("${e.spentOn.take(10)} · ${e.pet?.name ?: "Общий"}", style = MaterialTheme.typography.bodySmall)
                                }
                                Text(money(e.amount), fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
    val cl = cats.data
    val pl = pets.data ?: emptyList()
    if (creating && cl != null) ExpenseDialog(null, cl, pl, petFilter, { creating = false }, null) { creating = false; tick++ }
    editing?.let { e -> if (cl != null) ExpenseDialog(e, cl, pl, null, { editing = null }, { delete = e; editing = null }) { editing = null; tick++ } }
    delete?.let { e ->
        Confirm("Удалить расход?", "${money(e.amount)} · ${e.category?.nameRu ?: ""} будет удалён без возможности восстановления.", "Удалить", { delete = null }) {
            scope.launch {
                try { app.api.deleteExpense(e.id); msg = null } catch (ex: Exception) { msg = ex.userMessage() }
                delete = null; tick++
            }
        }
    }
}

@Composable
private fun ExpenseDialog(
    initial: ExpenseDto?, cats: List<ExpenseCategory>, pets: List<Pet>, defaultPet: String?,
    onDismiss: () -> Unit, onDelete: (() -> Unit)?, onSaved: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var amount by remember { mutableStateOf(initial?.amount?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: "") }
    var catId by remember { mutableStateOf(initial?.categoryId ?: initial?.category?.id ?: cats.firstOrNull()?.id) }
    var petId by remember { mutableStateOf(if (initial != null) (initial.petId ?: initial.pet?.id) else defaultPet) }
    var date by remember { mutableStateOf(initial?.spentOn?.take(10) ?: dayStr(0)) }
    var title by remember { mutableStateOf(initial?.title ?: "") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (initial == null) "Новый расход" else "Правка расхода") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(amount, { amount = it.replace(',', '.') }, label = { Text("Сумма, ₽") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                Text("Категория", style = MaterialTheme.typography.bodySmall)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    cats.forEach { c -> FilterChip(catId == c.id, { catId = c.id }, { Text(c.nameRu) }) }
                }
                Text("Питомец", style = MaterialTheme.typography.bodySmall)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(petId == null, { petId = null }, { Text("Общий") })
                    pets.forEach { pt -> FilterChip(petId == pt.id, { petId = pt.id }, { Text(pt.name) }) }
                }
                OutlinedTextField(date, { date = it.trim() }, label = { Text("Дата (ГГГГ-ММ-ДД)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(title, { title = it.take(200) }, label = { Text("Описание") }, modifier = Modifier.fillMaxWidth())
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (onDelete != null) TextButton(enabled = !busy, onClick = onDelete) { Text("Удалить расход", color = Danger) }
            }
        },
        confirmButton = {
            Button(enabled = !busy, onClick = {
                val amt = amount.toDoubleOrNull()
                val cid = catId
                when {
                    amt == null || amt <= 0.0 -> err = "Введите сумму больше 0"
                    cid == null -> err = "Выберите категорию"
                    !DATE_RE.matches(date) -> err = "Дата в формате ГГГГ-ММ-ДД"
                    else -> scope.launch {
                        busy = true; err = null
                        val t = title.trim().ifBlank { null }
                        try {
                            val api = HwpApp.instance.api
                            if (initial == null) api.addExpense(ExpenseCreate(petId, cid, amt, date, t)) else api.editExpense(initial.id, ExpenseEdit(cid, amt, date, t, petId))
                            onSaved()
                        } catch (e: Exception) { err = e.userMessage(); busy = false }
                    }
                }
            }) { Text("Сохранить") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Отмена") } },
    )
}

@Composable
fun TrustedDevicesScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    var tick by remember { mutableStateOf(0) }
    val list = rememberLoad(tick) { app.api.trustedDevices() }
    val currentId = app.prefs.trustToken?.substringBefore('.')
    var revoke by remember { mutableStateOf<TrustedDeviceDto?>(null) }
    var revokeAll by remember { mutableStateOf(false) }
    var msg by remember { mutableStateOf<String?>(null) }
    Scaffold(topBar = { TopBar("Доверенные устройства", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                "С этих устройств можно войти без кода из письма (30 дней с последнего входа). Отзыв доверия не завершает текущие сессии: просто следующий вход потребует код.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            msg?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            LoadBox(list) { items ->
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (items.isEmpty()) EmptyView("Доверенных устройств нет")
                    items.forEach { d ->
                        Card(Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text((d.model?.takeIf { it.isNotBlank() } ?: d.platform ?: "Устройство") + if (d.id == currentId) " · это устройство" else "", fontWeight = FontWeight.Medium)
                                    d.lastSeenAt?.let { Text("Последняя активность: ${fmtDateTime(it)}", style = MaterialTheme.typography.bodySmall) }
                                    d.expiresAt?.let { Text("Вход без кода до ${fmtDate(it)}", style = MaterialTheme.typography.bodySmall) }
                                }
                                TextButton(onClick = { revoke = d }) { Text("Отозвать", color = Danger) }
                            }
                        }
                    }
                    if (items.size > 1) OutlinedButton(onClick = { revokeAll = true }, modifier = Modifier.fillMaxWidth()) { Text("Отозвать доверие всем устройствам", color = Danger) }
                }
            }
        }
    }
    revoke?.let { d ->
        Confirm("Отозвать доверие?", "С этого устройства потребуется код из письма при следующем входе.", "Отозвать", { revoke = null }) {
            scope.launch {
                try { app.api.untrust(d.id); if (d.id == currentId) app.prefs.clearTrust(); msg = null } catch (e: Exception) { msg = e.userMessage() }
                revoke = null; tick++
            }
        }
    }
    if (revokeAll) {
        Confirm("Отозвать доверие всем?", "Вход без кода будет отключён на всех устройствах, включая это.", "Отозвать все", { revokeAll = false }) {
            scope.launch {
                try { app.api.revokeAllTrusted(); app.prefs.clearTrust(); msg = null } catch (e: Exception) { msg = e.userMessage() }
                revokeAll = false; tick++
            }
        }
    }
}
