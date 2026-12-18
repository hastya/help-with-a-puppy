package ru.helpwithapet.app.ui.screens

import androidx.activity.compose.BackHandler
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
import java.util.Calendar

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.4). ДЛЯ РАЗРАБОТЧИКА: ручной план питания и журнал кормлений. Экраны открываются из NutritionScreen (CareScreens.kt) кнопками
 * «Мой план питания» и «Журнал кормлений» (без отдельных маршрутов). Маршруты сервера: nutrition.controller.ts.
 *  - План: тип питания, цель, кормлений в день, лакомства (ккал), пункты (корм, каша, мясо, витамины, лакомства; до 20). Сохранение создаёт новую
 *    версию плана; предупреждения (отклонение >15% от нормы, лакомства >10%) считает сервер. Помощник (caretaker) план менять не может —
 *    сервер вернёт ошибку, она покажется в диалоге.
 *  - Журнал: кормления за сегодня / вчера / позавчера, отмена кормления (отменённые не считаются в «Сегодня» и отчётах).
 */
private val GOAL_RU = mapOf("maintain" to "Поддержание", "lose" to "Снижение", "gain" to "Набор")

@Composable
fun NutritionPlanScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    var tick by remember { mutableStateOf(0) }
    val dicts = rememberLoad { app.api.nutritionDicts() }
    val st = rememberLoad(petId, tick) { app.api.nutritionPlan(petId) }
    var editing by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    val d = dicts.data
    if (editing && d != null) {
        PlanEditor(petId, st.data?.plan, d, onBack = { editing = false }, onSaved = { editing = false; tick++ })
        return
    }
    Scaffold(topBar = { TopBar("Мой план питания", onBack) }) { p ->
        LoadBox(st) { r ->
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                val plan = r.plan
                if (plan == null) {
                    EmptyView("Ручной план не задан")
                    Button(enabled = d != null, onClick = { editing = true }, modifier = Modifier.fillMaxWidth()) { Text("Создать план") }
                } else {
                    SectionCard("Рацион") {
                        KV("Тип питания", d?.dietTypes?.firstOrNull { it.code == plan.dietType }?.nameRu ?: plan.dietType)
                        KV("Цель", GOAL_RU[plan.goal] ?: plan.goal)
                        KV("Кормлений в день", "${plan.mealsPerDay}")
                        plan.treatsKcalPerDay?.let { KV("Лакомства", "${it.toInt()} ккал в день") }
                        plan.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                    }
                    SectionCard("Пункты рациона") {
                        plan.items.forEach { i ->
                            val kind = d?.itemKinds?.firstOrNull { it.code == i.kind }?.nameRu ?: i.kind
                            Text("${i.name} · $kind", fontWeight = FontWeight.Medium)
                            Text(listOfNotNull(i.gramsPerDay?.let { "${it.toInt()} г/день" }, i.kcalPer100g?.let { "${it.toInt()} ккал/100 г" }, "${i.timesPerDay} р/день").joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                            i.note?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                    r.summary?.let { s ->
                        SectionCard("Калорийность") {
                            KV("Рацион", s.kcalTotal?.let { "${it.toInt()} ккал" })
                            KV("Расчётная норма (MER)", s.merKcal?.let { "${it.toInt()} ккал" })
                            s.deviationPct?.let { KV("Отклонение", "${it.toInt()}%") }
                            s.warnings.forEach { w -> Text(w.text, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                            r.calc?.disclaimer?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(enabled = d != null, onClick = { editing = true }) { Text("Изменить") }
                        OutlinedButton(onClick = { removing = true }) { Text("Снять план", color = Danger) }
                    }
                }
            }
        }
    }
    if (removing) Confirm("Снять план питания?", "Ручной план станет неактивным; автоматический расчёт на экране «Питание» останется.", "Снять", { removing = false }) {
        scope.launch { runCatching { app.api.deleteNutritionPlan(petId) }; removing = false; tick++ }
    }
}

@Composable
private fun PlanEditor(petId: String, plan: PlanDto?, d: NutritionDicts, onBack: () -> Unit, onSaved: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    var dietType by remember { mutableStateOf(plan?.dietType ?: d.dietTypes.firstOrNull()?.code ?: "kibble") }
    var goal by remember { mutableStateOf(plan?.goal ?: "maintain") }
    var meals by remember { mutableStateOf(plan?.mealsPerDay?.toString() ?: "") }
    var treats by remember { mutableStateOf(plan?.treatsKcalPerDay?.toInt()?.toString() ?: "") }
    var note by remember { mutableStateOf(plan?.note ?: "") }
    val items = remember {
        mutableStateListOf<PlanItemReq>().apply { plan?.items?.forEach { add(PlanItemReq(it.kind, it.name, it.foodProductId, it.gramsPerDay?.toInt(), it.kcalPer100g, it.timesPerDay, it.note)) } }
    }
    var editIdx by remember { mutableStateOf<Int?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    BackHandler(true) { onBack() }
    Scaffold(topBar = { TopBar(if (plan == null) "Новый план питания" else "Изменить план", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Тип питания", style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { d.dietTypes.forEach { t -> FilterChip(dietType == t.code, { dietType = t.code }, { Text(t.nameRu.ifBlank { t.code }) }) } }
            Text("Цель", style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { GOAL_RU.forEach { (k, v) -> FilterChip(goal == k, { goal = k }, { Text(v) }) } }
            OutlinedTextField(meals, { meals = it.filter(Char::isDigit) }, label = { Text("Кормлений в день (1–8, пусто — по расчёту)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(treats, { treats = it.filter(Char::isDigit) }, label = { Text("Лакомства, ккал в день") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(note, { note = it }, label = { Text("Заметка") }, minLines = 2, modifier = Modifier.fillMaxWidth())
            Text("Пункты рациона (${items.size} из 20)", style = MaterialTheme.typography.titleSmall)
            items.forEachIndexed { idx, i ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(i.name, fontWeight = FontWeight.Medium)
                            Text(listOfNotNull(d.itemKinds.firstOrNull { it.code == i.kind }?.nameRu ?: i.kind, i.gramsPerDay?.let { "$it г/день" }, i.kcalPer100g?.let { "${it.toInt()} ккал/100 г" }).joinToString(" · "), style = MaterialTheme.typography.bodySmall)
                        }
                        TextButton(onClick = { editIdx = idx }) { Text("Правка") }
                        TextButton(onClick = { items.removeAt(idx) }) { Text("Удалить", color = Danger) }
                    }
                }
            }
            OutlinedButton(enabled = items.size < 20, onClick = { editIdx = -1 }) { Text("Добавить пункт") }
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(enabled = !busy && items.isNotEmpty(), modifier = Modifier.fillMaxWidth(), onClick = {
                scope.launch {
                    busy = true; err = null
                    try {
                        app.api.saveNutritionPlan(petId, PlanReq(dietType, goal, meals.toIntOrNull(), treats.toIntOrNull(), note.trim().ifBlank { null }, items.toList()))
                        onSaved()
                    } catch (e: Exception) { err = e.userMessage(); busy = false }
                }
            }) { Text("Сохранить план") }
            Text("Рацион ориентировочный: согласуйте его с ветеринарным врачом.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    editIdx?.let { idx ->
        PlanItemDialog(if (idx >= 0) items[idx] else null, d.itemKinds, { editIdx = null }) { item ->
            if (idx >= 0) items[idx] = item else items.add(item)
            editIdx = null
        }
    }
}

@Composable
private fun PlanItemDialog(initial: PlanItemReq?, kinds: List<DictItem>, onDismiss: () -> Unit, onOk: (PlanItemReq) -> Unit) {
    val app = HwpApp.instance
    var kind by remember { mutableStateOf(initial?.kind ?: kinds.firstOrNull()?.code ?: "food") }
    var name by remember { mutableStateOf(initial?.name ?: "") }
    var foodId by remember { mutableStateOf(initial?.foodProductId) }
    var grams by remember { mutableStateOf(initial?.gramsPerDay?.toString() ?: "") }
    var kcal by remember { mutableStateOf(initial?.kcalPer100g?.toString() ?: "") }
    var times by remember { mutableStateOf((initial?.timesPerDay ?: 1).toString()) }
    var note by remember { mutableStateOf(initial?.note ?: "") }
    var q by remember { mutableStateOf("") }
    val foods = rememberLoad(q, kind) { if (kind == "food" && q.length >= 2) app.api.foods(q) else emptyList() }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (initial == null) "Новый пункт" else "Правка пункта") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.horizontalScrollCompat(), horizontalArrangement = Arrangement.spacedBy(6.dp)) { kinds.forEach { k -> FilterChip(kind == k.code, { kind = k.code }, { Text(k.nameRu.ifBlank { k.code }) }) } }
                if (kind == "food") {
                    OutlinedTextField(q, { q = it }, label = { Text("Поиск корма в каталоге") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    foods.data?.take(5)?.forEach { f ->
                        Text("${f.brand} ${f.name}" + (f.kcalPer100g?.let { " · ${it.toInt()} ккал/100г" } ?: ""), Modifier.fillMaxWidth().clickable { name = "${f.brand} ${f.name}".trim(); foodId = f.id; f.kcalPer100g?.let { kcal = it.toString() }; q = "" }.padding(vertical = 4.dp), color = MaterialTheme.colorScheme.primary)
                    }
                }
                OutlinedTextField(name, { name = it }, label = { Text("Название") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(grams, { grams = it.filter(Char::isDigit) }, label = { Text("Граммов в день (0–5000)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(kcal, { kcal = it.replace(',', '.') }, label = { Text("Калорийность, ккал/100 г") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(times, { times = it.filter(Char::isDigit) }, label = { Text("Раз в день (1–10)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(note, { note = it }, label = { Text("Заметка") }, modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(enabled = name.isNotBlank(), onClick = {
                onOk(PlanItemReq(kind, name.trim(), foodId, grams.toIntOrNull(), kcal.toDoubleOrNull(), times.toIntOrNull() ?: 1, note.trim().ifBlank { null }))
            }) { Text("Готово") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } },
    )
}

@Composable
private fun Modifier.horizontalScrollCompat(): Modifier = this.then(Modifier.horizontalScroll(rememberScrollState()))

private fun dayRange(daysAgo: Int): Pair<String, String> {
    val c = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        add(Calendar.DAY_OF_YEAR, -daysAgo)
    }
    val f = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US).apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }
    val from = f.format(c.time)
    c.add(Calendar.DAY_OF_YEAR, 1)
    return from to f.format(c.time)
}

@Composable
fun FeedingLogScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val scope = rememberCoroutineScope()
    var daysAgo by remember { mutableStateOf(0) }
    var tick by remember { mutableStateOf(0) }
    var cancel by remember { mutableStateOf<FeedingEntry?>(null) }
    val list = rememberLoad(petId, daysAgo, tick) { val r = dayRange(daysAgo); app.api.feedings(petId, r.first, r.second) }
    Scaffold(topBar = { TopBar("Журнал кормлений", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(0 to "Сегодня", 1 to "Вчера", 2 to "2 дня назад").forEach { (k, v) -> FilterChip(daysAgo == k, { daysAgo = k }, { Text(v) }) }
            }
            LoadBox(list) { items ->
                if (items.isEmpty()) EmptyView("Кормлений нет")
                else Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items.forEach { f ->
                        Card(Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(fmtTime(f.fedAt) + (f.grams?.let { " · ${it.toInt()} г" } ?: ""), fontWeight = FontWeight.Medium)
                                    if (f.cancelled) Text("отменено", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (!f.cancelled) TextButton(onClick = { cancel = f }) { Text("Отменить", color = Danger) }
                            }
                        }
                    }
                }
            }
        }
    }
    cancel?.let { f ->
        Confirm("Отменить кормление?", "Запись перестанет учитываться в «Сегодня» и отчётах.", "Отменить", { cancel = null }) {
            scope.launch { runCatching { app.api.cancelFeeding(petId, f.id) }; cancel = null; tick++ }
        }
    }
}
