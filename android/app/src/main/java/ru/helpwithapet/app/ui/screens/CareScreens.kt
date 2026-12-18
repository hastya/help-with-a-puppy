package ru.helpwithapet.app.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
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
import java.util.UUID

/**
 * M-40 Питание: калькулятор RER/MER, выбор корма из справочника (608 позиций) → граммы в сутки и на кормление.
 * v0.2.0 (этап 4.4): добавлена карточка «Рацион и журнал» с кнопками «Мой план питания» и «Журнал кормлений»
 * (экраны в NutritionPlanScreens.kt, открываются внутри этого экрана, «Назад» возвращает к калькулятору). Остальное без изменений.
 */
@Composable
fun NutritionScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val n = rememberLoad(petId) { app.api.nutrition(petId) }
    var q by remember { mutableStateOf("") }
    var food by remember { mutableStateOf<Food?>(null) }
    var kcal by remember { mutableStateOf("") }
    var goal by remember { mutableStateOf("maintain") }
    var result by remember { mutableStateOf<NutritionCalc?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var sub by remember { mutableStateOf<String?>(null) }
    val foods = rememberLoad(q) { if (q.length >= 2) app.api.foods(q) else emptyList() }
    val scope = rememberCoroutineScope()
    BackHandler(sub != null) { sub = null }
    if (sub == "plan") { NutritionPlanScreen(petId) { sub = null; n.reload() }; return }
    if (sub == "log") { FeedingLogScreen(petId) { sub = null; n.reload() }; return }
    Scaffold(topBar = { TopBar("Питание", onBack) }) { p ->
        LoadBox(n) { data ->
            val c = result ?: data.calc
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionCard("Рацион и журнал") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { sub = "plan" }) { Text("Мой план питания") }
                        OutlinedButton(onClick = { sub = "log" }) { Text("Журнал кормлений") }
                    }
                }
                SectionCard("Суточная потребность") {
                    KV("Энергия покоя (RER)", c.rerKcal?.let { "${it.toInt()} ккал" })
                    KV("Суточная норма (MER)", c.merKcal?.let { "${it.toInt()} ккал" })
                    c.coefficientReason?.let { Text("Коэффициент ${c.coefficient ?: ""}: $it", style = MaterialTheme.typography.bodySmall) }
                    KV("Кормлений в день", "${c.mealsPerDay}")
                    if (c.dailyGrams != null) {
                        HorizontalDivider()
                        KV("Корм в сутки", "${c.dailyGrams!!.toInt()} г"); KV("На одно кормление", c.gramsPerMeal?.let { "${it.toInt()} г" })
                    }
                    if (c.needsVetConsult) Text("Рекомендуется согласовать рацион с ветеринаром", color = MaterialTheme.colorScheme.error)
                    c.disclaimer?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                SectionCard("Рассчитать порцию") {
                    if (food == null) {
                        OutlinedTextField(q, { q = it }, label = { Text("Корм (бренд или название)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        foods.data?.take(6)?.forEach { f ->
                            Text("${f.brand} ${f.name}" + (f.kcalPer100g?.let { " · ${it.toInt()} ккал/100г" } ?: ""), Modifier.fillMaxWidth().clickable { food = f }.padding(vertical = 6.dp), color = MaterialTheme.colorScheme.primary)
                        }
                        OutlinedTextField(kcal, { kcal = it.replace(',', '.') }, label = { Text("…или калорийность, ккал/100 г") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                    } else InputChip(true, { food = null }, { Text("${food!!.brand} ${food!!.name}") })
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("maintain" to "Поддержание", "lose" to "Снижение", "gain" to "Набор").forEach { (k, v) -> FilterChip(goal == k, { goal = k }, { Text(v) }) }
                    }
                    err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { scope.launch { try { result = app.api.nutritionCalc(petId, NutritionCalcReq(food?.id, kcal.toDoubleOrNull(), goal)) } catch (e: Exception) { err = e.userMessage() } } }) { Text("Рассчитать") }
                        Button(onClick = { scope.launch { try { result = app.api.nutritionCalc(petId, NutritionCalcReq(food?.id, kcal.toDoubleOrNull(), goal, save = true)); n.reload() } catch (e: Exception) { err = e.userMessage() } } }) { Text("Сохранить план") }
                    }
                }
                SectionCard("Сегодня") {
                    Text("Кормлений: ${data.feedingsToday.size} из ${c.mealsPerDay}")
                    data.feedingsToday.forEach { Text("${fmtTime(it.fedAt)}" + (it.grams?.let { g -> " · ${g.toInt()} г" } ?: ""), style = MaterialTheme.typography.bodySmall) }
                    Button(onClick = { scope.launch { runCatching { app.api.feeding(petId, FeedingReq(c.gramsPerMeal)) }; n.reload() } }) { Text("Отметить кормление") }
                }
            }
        }
    }
}

/**
 * M-50 Дрессировка: план по неделям, прогресс навыков, запись тренировки, рекомендации кинолога из админки.
 * v0.2.0 (этап 4.5): добавлена карточка «Занятия и навыки» (кнопки «История занятий» и «Мои навыки», экраны в TrainingExtraScreens.kt)
 * и кнопка «Убрать из плана» в карточке навыка (DELETE pets/:id/training/plan/items/:itemId). Остальное без изменений.
 */
@Composable
fun TrainingScreen(petId: String, onBack: () -> Unit) {
    val app = HwpApp.instance
    val t = rememberLoad(petId) { app.api.training(petId) }
    var open by remember { mutableStateOf<PlanItem?>(null) }
    var log by remember { mutableStateOf<PlanItem?>(null) }
    var removeItem by remember { mutableStateOf<PlanItem?>(null) }
    var sub by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    BackHandler(sub != null) { sub = null }
    if (sub == "sessions") { SessionsScreen(petId) { sub = null; t.reload() }; return }
    if (sub == "skills") { CustomSkillsScreen(petId) { sub = null; t.reload() }; return }
    Scaffold(topBar = { TopBar("Дрессировка", onBack) }) { p ->
        LoadBox(t) { tr ->
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionCard("Прогресс") {
                    LinearProgressIndicator(progress = { tr.progressPct / 100f }, Modifier.fillMaxWidth())
                    Text("Освоено ${tr.progressPct}% навыков · ${tr.sessionsCount} тренировок · ${tr.totalMinutes} мин")
                    tr.plan?.let { Text("Рекомендуемая нагрузка: ${it.dailyMinutes} мин в день, короткими подходами", style = MaterialTheme.typography.bodySmall) }
                }
                SectionCard("Занятия и навыки") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { sub = "sessions" }) { Text("История занятий") }
                        OutlinedButton(onClick = { sub = "skills" }) { Text("Мои навыки") }
                    }
                }
                if (tr.recommendations.isNotEmpty()) SectionCard("Рекомендации кинолога") {
                    tr.recommendations.forEach { r ->
                        Text(r.title, fontWeight = FontWeight.SemiBold); Text(r.body)
                        Text("${r.authorName ?: "Специалист"} · ${fmtDate(r.createdAt)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                val plan = tr.plan
                if (plan == null) EmptyView("План ещё не построен") { Button(onClick = { scope.launch { runCatching { app.api.rebuildTraining(petId) }; t.reload() } }) { Text("Построить план") } }
                else plan.items.groupBy { it.weekNumber }.toSortedMap().forEach { (week, items) ->
                    Text("Неделя $week", style = MaterialTheme.typography.titleMedium)
                    items.forEach { it ->
                        Card(Modifier.fillMaxWidth().clickable { open = it }) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(it.skill.nameRu, fontWeight = FontWeight.Medium)
                                    Text("Цель: ${it.targetReps} повторов · успешных сессий ${it.progress?.successCount ?: 0}", style = MaterialTheme.typography.bodySmall)
                                    it.adminNote?.let { n -> Text("Заметка специалиста: $n", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.secondary) }
                                }
                                val st = it.progress?.status ?: "not_started"
                                Chip(STATUS_RU[st] ?: st, statusColor(st))
                            }
                        }
                    }
                }
                if (plan != null) TextButton(onClick = { scope.launch { runCatching { app.api.rebuildTraining(petId) }; t.reload() } }) { Text("Пересобрать план по возрасту и целям") }
            }
        }
    }
    open?.let { item ->
        AlertDialog(onDismissRequest = { open = null }, title = { Text(item.skill.nameRu) }, text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Шаги", fontWeight = FontWeight.SemiBold)
                item.skill.stepsRu.forEachIndexed { i, s -> Text("${i + 1}. $s") }
                if (item.skill.commonMistakesRu.isNotEmpty()) { Text("Частые ошибки", fontWeight = FontWeight.SemiBold); item.skill.commonMistakesRu.forEach { Text("• $it") } }
                TextButton(onClick = { removeItem = item; open = null }) { Text("Убрать из плана", color = Danger) }
            }
        }, confirmButton = { Button(onClick = { log = item; open = null }) { Text("Записать тренировку") } }, dismissButton = { TextButton(onClick = { open = null }) { Text("Закрыть") } })
    }
    removeItem?.let { item ->
        Confirm("Убрать навык из плана?", "«${item.skill.nameRu}» исчезнет из плана; прогресс и занятия сохранятся.", "Убрать", { removeItem = null }) {
            scope.launch { runCatching { app.api.removePlanItem(petId, item.id) }; removeItem = null; t.reload() }
        }
    }
    log?.let { item ->
        var minutes by remember { mutableStateOf("10") }
        var success by remember { mutableFloatStateOf(3f) }
        var place by remember { mutableStateOf("home") }
        AlertDialog(onDismissRequest = { log = null }, title = { Text("Тренировка: ${item.skill.nameRu}") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(minutes, { minutes = it.filter(Char::isDigit) }, label = { Text("Минут") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                Text("Успешность: ${success.toInt()} из 5")
                Slider(success, { success = it }, valueRange = 1f..5f, steps = 3)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("home" to "Дом", "yard" to "Двор", "street" to "Улица", "park" to "Парк").forEach { (k, v) -> FilterChip(place == k, { place = k }, { Text(v) }) }
                }
                Text("Навык считается освоенным после 3 успешных сессий (4–5 баллов) в разных местах.", style = MaterialTheme.typography.bodySmall)
            }
        }, confirmButton = {
            Button(onClick = {
                scope.launch {
                    runCatching { app.api.logSession(petId, SessionReq(item.skill.id, minutes.toIntOrNull() ?: 10, success.toInt(), locationTag = place, clientUuid = UUID.randomUUID().toString())) }
                    log = null; t.reload()
                }
            }) { Text("Сохранить") }
        }, dismissButton = { TextButton(onClick = { log = null }) { Text("Отмена") } })
    }
}
