package ru.helpwithapet.app.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.notify.MedReminders
import ru.helpwithapet.app.ui.components.*
import java.time.LocalDate

/** M-30 Вес: график фактического веса на фоне коридора нормы (p3–p97) и медианы породы */
@Composable
fun WeightScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val w = rememberLoad(petId) { app.api.weights(petId) }
    var add by remember { mutableStateOf(false) }
    Scaffold(topBar = { TopBar("Вес и рост", onBack) }, floatingActionButton = { FloatingActionButton(onClick = { add = true }) { Icon(Icons.Filled.Add, "Добавить вес") } }) { p ->
        LoadBox(w) { data ->
            LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    SectionCard("График") {
                        WeightChart(data, Modifier.fillMaxWidth().height(220.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Legend(MaterialTheme.colorScheme.primary, "Вес"); Legend(MaterialTheme.colorScheme.secondary, "Медиана"); Legend(MaterialTheme.colorScheme.secondary.copy(alpha = .25f), "Коридор нормы")
                        }
                        data.status?.let { s ->
                            Text("Статус: ${zoneText(s.zone)}" + (s.deviationPct?.let { String.format(java.util.Locale("ru"), " (%+.0f%% от медианы)", it) } ?: ""), color = statusColor(s.zone ?: ""), fontWeight = FontWeight.Medium)
                            if (s.rapidLoss) Text("Резкая потеря веса — рекомендуется визит к ветеринару", color = MaterialTheme.colorScheme.error)
                        }
                        Text("Взвешивайте каждые ${data.reminderEveryDays} дн. Норма ориентировочная, рассчитана по кривой роста породы.", style = MaterialTheme.typography.bodySmall)
                    }
                }
                items(data.logs.reversed(), key = { it.id }) { l ->
                    ListItem(headlineContent = { Text(fmtKg(l.weightKg)) }, supportingContent = { Text("${fmtDate(l.date)} · ${ageText(l.ageMonths)}" + (l.note?.let { " · $it" } ?: "")) })
                }
            }
        }
    }
    if (add) {
        var v by remember { mutableStateOf("") }
        var note by remember { mutableStateOf("") }
        var err by remember { mutableStateOf<String?>(null) }
        val scope = rememberCoroutineScope()
        AlertDialog(onDismissRequest = { add = false }, title = { Text("Новое взвешивание") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(v, { v = it.replace(',', '.') }, label = { Text("Вес, кг") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                OutlinedTextField(note, { note = it }, label = { Text("Заметка") }, singleLine = true)
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        }, confirmButton = {
            Button(onClick = {
                val kg = v.toDoubleOrNull() ?: run { err = "Введите число"; return@Button }
                scope.launch { try { app.api.addWeight(petId, WeightReq(kg, note.ifBlank { null })); add = false; w.reload() } catch (e: Exception) { err = e.userMessage() } }
            }) { Text("Сохранить") }
        }, dismissButton = { TextButton(onClick = { add = false }) { Text("Отмена") } })
    }
}

@Composable
private fun Legend(c: Color, t: String) {
    Row(verticalAlignment = Alignment.CenterVertically) { Canvas(Modifier.size(10.dp)) { drawCircle(c) }; Spacer(Modifier.width(4.dp)); Text(t, style = MaterialTheme.typography.labelSmall) }
}

/** Простой график на Canvas (без сторонних библиотек): ось X — возраст в месяцах, Y — кг */
@Composable
fun WeightChart(d: Weights, modifier: Modifier) {
    val primary = MaterialTheme.colorScheme.primary
    val sec = MaterialTheme.colorScheme.secondary
    val grid = MaterialTheme.colorScheme.outlineVariant
    val pts = d.logs.mapNotNull { l -> l.weightKg?.let { (l.ageMonths ?: 0).toFloat() to it.toFloat() } }
    val norm = d.norm.filter { it.p50 != null }
    if (pts.isEmpty() && norm.isEmpty()) { Text("Нет данных — добавьте первое взвешивание"); return }
    val maxX = maxOf(pts.maxOfOrNull { it.first } ?: 1f, norm.maxOfOrNull { it.ageMonths.toFloat() } ?: 1f, 1f)
    val maxY = maxOf(pts.maxOfOrNull { it.second } ?: 1f, norm.maxOfOrNull { (it.p97 ?: it.p50!!).toFloat() } ?: 1f) * 1.1f
    Canvas(modifier) {
        val w = size.width; val h = size.height
        fun x(v: Float) = v / maxX * w
        fun y(v: Float) = h - v / maxY * h
        for (i in 0..4) { val yy = h * i / 4; drawLine(grid, Offset(0f, yy), Offset(w, yy), 1f) }
        if (norm.isNotEmpty()) {
            val band = Path().apply {
                norm.forEachIndexed { i, n -> val px = x(n.ageMonths.toFloat()); val py = y((n.p97 ?: n.p50!!).toFloat()); if (i == 0) moveTo(px, py) else lineTo(px, py) }
                norm.reversed().forEach { n -> lineTo(x(n.ageMonths.toFloat()), y((n.p3 ?: n.p50!!).toFloat())) }
                close()
            }
            drawPath(band, sec.copy(alpha = .18f))
            val med = Path().apply { norm.forEachIndexed { i, n -> val px = x(n.ageMonths.toFloat()); val py = y(n.p50!!.toFloat()); if (i == 0) moveTo(px, py) else lineTo(px, py) } }
            drawPath(med, sec, style = Stroke(3f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f))))
        }
        if (pts.isNotEmpty()) {
            val line = Path().apply { pts.forEachIndexed { i, (a, b) -> if (i == 0) moveTo(x(a), y(b)) else lineTo(x(a), y(b)) } }
            drawPath(line, primary, style = Stroke(5f))
            pts.forEach { (a, b) -> drawCircle(primary, 7f, Offset(x(a), y(b))) }
        }
    }
    Row(Modifier.fillMaxWidth()) { Text("0 мес", style = MaterialTheme.typography.labelSmall, modifier = Modifier.weight(1f)); Text("${maxX.toInt()} мес · до ${"%.0f".format(maxY)} кг", style = MaterialTheme.typography.labelSmall) }
}

/** M-31 Прививки и обработки: календарь по протоколу, отметка «Сделано»/«Пропущено» (с причиной) */
@Composable
fun VaccinationsScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val list = rememberLoad(petId) { app.api.vaccinations(petId) }
    var sel by remember { mutableStateOf<Vaccination?>(null) }
    var add by remember { mutableStateOf(false) }
    Scaffold(topBar = { TopBar("Прививки и обработки", onBack) }, floatingActionButton = { FloatingActionButton(onClick = { add = true }) { Icon(Icons.Filled.Add, "Добавить") } }) { p ->
        LoadBox(list) { items ->
            val upcoming = items.filter { it.status == "planned" || it.status == "overdue" }.sortedBy { it.plannedDate }
            val past = items.filter { it.status == "done" || it.status == "skipped" }.sortedByDescending { it.performedDate ?: it.plannedDate }
            LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item { MedDisclaimer() }
                item { Text("Предстоящие", style = MaterialTheme.typography.titleMedium) }
                if (upcoming.isEmpty()) item { Text("Нет запланированных событий", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                items(upcoming, key = { it.id }) { v -> VaccRow(v) { sel = v } }
                item { Text("История", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp)) }
                items(past, key = { it.id }) { v -> VaccRow(v) {} }
            }
        }
    }
    sel?.let { v ->
        var product by remember { mutableStateOf("") }
        var reason by remember { mutableStateOf("") }
        var err by remember { mutableStateOf<String?>(null) }
        val scope = rememberCoroutineScope()
        fun save(status: String) = scope.launch {
            try { app.api.updateVaccination(petId, v.id, VaccinationUpdate(status, if (status == "done") LocalDate.now().toString() else null, product.ifBlank { null }, reason.ifBlank { null })); sel = null; list.reload() }
            catch (e: Exception) { err = e.userMessage() }
        }
        AlertDialog(onDismissRequest = { sel = null }, title = { Text(v.title) }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Плановая дата: ${fmtDate(v.plannedDate)}")
                OutlinedTextField(product, { product = it }, label = { Text("Препарат (необязательно)") }, singleLine = true)
                OutlinedTextField(reason, { reason = it }, label = { Text("Причина пропуска") }, singleLine = true)
                err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        }, confirmButton = { Button(onClick = { save("done") }) { Text("Сделано сегодня") } },
            dismissButton = { TextButton(onClick = { save("skipped") }) { Text("Пропущено") } })
    }
    if (add) {
        var title by remember { mutableStateOf("") }
        var date by remember { mutableStateOf(LocalDate.now().toString()) }
        var done by remember { mutableStateOf(false) }
        var pick by remember { mutableStateOf(false) }
        val scope = rememberCoroutineScope()
        AlertDialog(onDismissRequest = { add = false }, title = { Text("Новая запись") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(title, { title = it }, label = { Text("Название (вакцина / обработка)") }, singleLine = true)
                OutlinedButton(onClick = { pick = true }) { Text("Дата: ${fmtDate(date)}") }
                CheckRow(done, { done = it }, "Уже сделано")
            }
        }, confirmButton = {
            Button(enabled = title.isNotBlank(), onClick = {
                scope.launch { runCatching { app.api.addVaccination(petId, VaccinationCreate(title, if (done) null else date, if (done) date else null)) }; add = false; list.reload() }
            }) { Text("Сохранить") }
        }, dismissButton = { TextButton(onClick = { add = false }) { Text("Отмена") } })
        if (pick) DateDialog(date, { pick = false }) { date = it; pick = false }
    }
}

@Composable
private fun VaccRow(v: Vaccination, onClick: () -> Unit) {
    Card(Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(v.title, fontWeight = FontWeight.Medium)
                Text(if (v.status == "done") "Сделано ${fmtDate(v.performedDate)}" + (v.productName?.let { " · $it" } ?: "") else "План: ${fmtDate(v.plannedDate)}" + (v.skipReason?.let { " · $it" } ?: ""), style = MaterialTheme.typography.bodySmall)
            }
            Chip(STATUS_RU[v.status] ?: v.status, statusColor(v.status))
        }
    }
}

/** M-33 Лекарства: приёмы на сегодня/завтра (Дано / Пропустить) и курсы с % соблюдения */
@Composable
fun MedsScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val courses = rememberLoad(petId) { app.api.medCourses(petId) }
    val adm = rememberLoad(petId) { app.api.administrations(petId) }
    var add by remember { mutableStateOf(false) }
    var skip by remember { mutableStateOf<Administration?>(null) }
    val scope = rememberCoroutineScope()
    fun mark(a: Administration, status: String, reason: String? = null) = scope.launch {
        runCatching { app.api.markAdministration(petId, a.id, AdmMark(status, reason)) }; adm.reload(); courses.reload()
    }
    Scaffold(topBar = { TopBar("Лекарства", onBack) }, floatingActionButton = { ExtendedFloatingActionButton(onClick = { add = true }, icon = { Icon(Icons.Filled.Add, null) }, text = { Text("Курс") }) }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            MedDisclaimer()
            Text("Ближайшие приёмы", style = MaterialTheme.typography.titleMedium)
            when {
                adm.data == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
                adm.data!!.isEmpty() -> Text("Нет запланированных приёмов", color = MaterialTheme.colorScheme.onSurfaceVariant)
                else -> adm.data!!.forEach { a ->
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) { Text("${fmtDateTime(a.scheduledAt)}  ${a.title}", fontWeight = FontWeight.Medium); if (a.course?.isCritical == true) Text("Критичный препарат", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                            if (a.status == "pending" || a.status == "snoozed") {
                                TextButton(onClick = { skip = a }) { Text("Пропустить") }
                                FilledTonalButton(onClick = { mark(a, "done") }) { Text("Дано") }
                            } else Chip(STATUS_RU[a.status] ?: a.status, statusColor(a.status))
                        }
                    }
                }
            }
            Text("Курсы", style = MaterialTheme.typography.titleMedium)
            courses.data?.let { list ->
                if (list.isEmpty()) Text("Курсов нет. Добавьте препарат, назначенный ветеринаром.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                list.forEach { c ->
                    SectionCard(c.title, action = { Chip(STATUS_RU[c.status] ?: c.status, statusColor(c.status)) }) {
                        Text("${c.doseValue?.let { if (it % 1.0 == 0.0) it.toInt().toString() else it.toString() } ?: ""} ${c.doseUnit} · ${c.timesLocal.joinToString(", ")}" + if (c.withFood) " · с едой" else "")
                        Text("${fmtDate(c.startDate)} — ${c.endDate?.let { fmtDate(it) } ?: "бессрочно"}", style = MaterialTheme.typography.bodySmall)
                        c.stats?.let { s -> Text("Соблюдение: ${s.adherencePct?.let { "$it%" } ?: "—"} (дано ${s.done}, пропущено ${s.missed})", style = MaterialTheme.typography.bodySmall) }
                        if (c.status == "active") TextButton(onClick = { scope.launch { runCatching { app.api.updateCourse(petId, c.id, mapOf("status" to "completed")) }; courses.reload(); adm.reload() } }) { Text("Завершить курс") }
                    }
                }
            }
            Spacer(Modifier.height(72.dp))
        }
    }
    skip?.let { a ->
        var reason by remember { mutableStateOf("") }
        AlertDialog(onDismissRequest = { skip = null }, title = { Text("Пропуск приёма") }, text = {
            OutlinedTextField(reason, { reason = it }, label = { Text("Причина") })
        }, confirmButton = { Button(enabled = reason.isNotBlank(), onClick = { mark(a, "skipped", reason); skip = null }) { Text("Сохранить") } },
            dismissButton = { TextButton(onClick = { skip = null }) { Text("Отмена") } })
    }
    if (add) AddCourseDialog(petId, { add = false }) { add = false; courses.reload(); adm.reload(); scope.launch { MedReminders.scheduleAll(ctx) } }
}

/** Мастер курса (ТЗ §2.6.3) в компактном виде: препарат → доза → время приёмов → длительность */
@Composable
private fun AddCourseDialog(petId: String, onDismiss: () -> Unit, onSaved: () -> Unit) {
    val app = HwpApp.instance
    var q by remember { mutableStateOf("") }
    var med by remember { mutableStateOf<Medication?>(null) }
    var dose by remember { mutableStateOf("1") }
    var unit by remember { mutableStateOf("tab") }
    var times by remember { mutableStateOf("09:00, 21:00") }
    var days by remember { mutableStateOf("7") }
    var withFood by remember { mutableStateOf(false) }
    var critical by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    val meds = rememberLoad(q) { app.api.medications(q.ifBlank { null }) }
    val scope = rememberCoroutineScope()
    AlertDialog(onDismissRequest = onDismiss, title = { Text("Новый курс") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(q, { q = it; med = null }, label = { Text("Препарат (поиск или своё название)") }, singleLine = true)
            if (med == null) meds.data?.take(5)?.forEach { m -> Text(m.name, Modifier.fillMaxWidth().clickable { med = m; q = m.name; unit = m.defaultDoseUnit }.padding(vertical = 4.dp), color = MaterialTheme.colorScheme.primary) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(dose, { dose = it.replace(',', '.') }, label = { Text("Доза") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                OutlinedTextField(unit, { unit = it }, label = { Text("Ед.") }, singleLine = true, modifier = Modifier.weight(1f))
            }
            OutlinedTextField(times, { times = it }, label = { Text("Время приёмов (через запятую)") }, singleLine = true)
            OutlinedTextField(days, { days = it.filter(Char::isDigit) }, label = { Text("Длительность, дней (пусто = бессрочно)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            CheckRow(withFood, { withFood = it }, "Давать с едой")
            CheckRow(critical, { critical = it }, "Критичный (нельзя пропускать)")
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }, confirmButton = {
        Button(onClick = {
            val t = times.split(',', ' ', ';').map { it.trim() }.filter { Regex("^\\d{1,2}:\\d{2}$").matches(it) }.map { it.padStart(5, '0') }
            if (q.isBlank() || t.isEmpty()) { err = "Укажите препарат и время приёма в формате ЧЧ:ММ"; return@Button }
            scope.launch {
                try {
                    app.api.addCourse(petId, MedCourseCreate(med?.id, if (med == null) q.trim() else null, dose.toDoubleOrNull() ?: 1.0, unit, t, days.toIntOrNull(), withFood, critical))
                    onSaved()
                } catch (e: Exception) { err = e.userMessage() }
            }
        }) { Text("Сохранить") }
    }, dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } })
}
