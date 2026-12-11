package ru.helpwithapet.app.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.Routes
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger
import ru.helpwithapet.app.ui.theme.Ok
import ru.helpwithapet.app.ui.theme.Warning

/**
 * M-60 SOS: клиники 24/7 региона (из офлайн-кеша — работает без интернета), «моя клиника», переходы
 * к проверке симптомов и стоп-листу продуктов. Звонок — через системный набор номера.
 */
@Composable
fun SosScreen(nav: NavHostController) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val bundle = rememberLoad { app.cache.refresh(app.api) }
    val mine = rememberLoad { runCatching { app.api.myClinics() }.getOrDefault(emptyList()) }
    var add by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun call(phone: String) = ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.filter { it.isDigit() || it == '+' })))
    Scaffold(topBar = { TopBar("SOS", { nav.popBackStack() }) }) { p ->
        LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Surface(color = Danger.copy(alpha = .1f), shape = MaterialTheme.shapes.medium) {
                    Column(Modifier.padding(16.dp)) {
                        Text("Если питомец без сознания, не дышит, сильное кровотечение, судороги, отравление — сразу звоните в круглосуточную клинику.", color = Danger, fontWeight = FontWeight.Medium)
                    }
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { nav.navigate(Routes.SYMPTOMS) }, Modifier.weight(1f)) { Text("Проверить симптомы") }
                    OutlinedButton(onClick = { nav.navigate(Routes.STOPLIST) }, Modifier.weight(1f)) { Text("Стоп-лист еды") }
                }
            }
            item { Row { Text("Мои клиники", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f)); TextButton(onClick = { add = true }) { Text("Добавить") } } }
            items(mine.data.orEmpty(), key = { "m" + it.id }) { c -> ClinicCard(c, ::call) { scope.launch { runCatching { app.api.deleteClinic(c.id) }; mine.reload() } } }
            item { Text("Круглосуточные клиники", style = MaterialTheme.typography.titleMedium) }
            val list = bundle.data?.clinics.orEmpty()
            if (list.isEmpty() && !bundle.loading) item { Text("Нет данных. Подключитесь к интернету один раз, чтобы список сохранился офлайн.") }
            items(list, key = { it.id }) { c -> ClinicCard(c, ::call, null) }
            item { Text("Список клиник предоставлен справочно. Перед поездкой уточняйте режим работы по телефону.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
    if (add) {
        var name by remember { mutableStateOf("") }
        var phone by remember { mutableStateOf("") }
        var addr by remember { mutableStateOf("") }
        var h24 by remember { mutableStateOf(false) }
        AlertDialog(onDismissRequest = { add = false }, title = { Text("Моя клиника") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(name, { name = it }, label = { Text("Название") }, singleLine = true)
                OutlinedTextField(phone, { phone = it }, label = { Text("Телефон") }, singleLine = true)
                OutlinedTextField(addr, { addr = it }, label = { Text("Адрес") }, singleLine = true)
                CheckRow(h24, { h24 = it }, "Круглосуточно")
            }
        }, confirmButton = { Button(enabled = name.isNotBlank() && phone.length >= 5, onClick = { scope.launch { runCatching { app.api.addClinic(ClinicCreate(name, phone, addr.ifBlank { null }, h24)) }; add = false; mine.reload() } }) { Text("Сохранить") } },
            dismissButton = { TextButton(onClick = { add = false }) { Text("Отмена") } })
    }
}

@Composable
private fun ClinicCard(c: Clinic, call: (String) -> Unit, onDelete: (() -> Unit)?) {
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(c.name, fontWeight = FontWeight.SemiBold)
                Text(listOfNotNull(c.city, c.address).joinToString(", "), style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { if (c.is24h) Chip("24/7", Ok); c.workingHours?.let { Text(it, style = MaterialTheme.typography.bodySmall) } }
            }
            if (onDelete != null) IconButton(onClick = onDelete) { Icon(Icons.Filled.Delete, "Удалить") }
            FilledIconButton(onClick = { call(c.phone) }) { Icon(Icons.Filled.Call, "Позвонить") }
        }
    }
}

/** M-61 Проверка симптомов: выбор признаков → уровень срочности (красный/жёлтый/зелёный) по правилам */
@Composable
fun SymptomScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    val bundle = rememberLoad { app.cache.refresh(app.api) }
    val sel = remember { mutableStateListOf<String>() }
    var result by remember { mutableStateOf<SymptomResult?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Scaffold(topBar = { TopBar("Проверка симптомов", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            MedDisclaimer()
            result?.let { r ->
                val color = when (r.urgency) { "red" -> Danger; "yellow" -> Warning; else -> Ok }
                Surface(color = color.copy(alpha = .12f), shape = MaterialTheme.shapes.medium) {
                    Column(Modifier.padding(16.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(when (r.urgency) { "red" -> "Экстренно"; "yellow" -> "Нужен визит к врачу в ближайшее время"; else -> "Наблюдайте" }, color = color, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                        Text(r.adviceRu)
                        r.redFlags.forEach { Text("• $it", color = Danger) }
                    }
                }
            }
            bundle.data?.symptoms?.groupBy { it.bodySystem ?: "Общее" }?.forEach { (sys, list) ->
                Text(sys, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 6.dp))
                list.forEach { s -> CheckRow(s.code in sel, { if (it) sel.add(s.code) else sel.remove(s.code) }, s.nameRu + if (s.isRedFlag) " (!)" else "") }
            } ?: if (bundle.loading) LinearProgressIndicator(Modifier.fillMaxWidth()) else Text("Справочник недоступен офлайн. Подключитесь к интернету.")
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(enabled = sel.isNotEmpty(), modifier = Modifier.fillMaxWidth(), onClick = {
                scope.launch {
                    err = null
                    result = try { app.api.symptomCheck(SymptomCheckReq(app.prefs.activePetId, sel.toList())) } catch (e: Exception) {
                        // Офлайн-фолбэк: срочность = максимум из базовых уровней выбранных симптомов
                        val chosen = bundle.data?.symptoms.orEmpty().filter { it.code in sel }
                        val u = when { chosen.any { it.isRedFlag || it.baseUrgency == "red" } -> "red"; chosen.any { it.baseUrgency == "yellow" } -> "yellow"; else -> "green" }
                        err = "Нет связи — оценка выполнена офлайн"
                        SymptomResult(u, if (u == "red") "Немедленно обратитесь в круглосуточную клинику." else "Понаблюдайте и при ухудшении обратитесь к ветеринару.", chosen.filter { it.isRedFlag }.map { it.nameRu })
                    }
                }
            }) { Text("Оценить срочность") }
        }
    }
}

/** M-62 Стоп-лист продуктов (опасная еда) — доступен офлайн */
@Composable
fun StopListScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    val bundle = rememberLoad { app.cache.refresh(app.api) }
    var q by remember { mutableStateOf("") }
    Scaffold(topBar = { TopBar("Стоп-лист продуктов", onBack) }) { p ->
        LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { OutlinedTextField(q, { q = it }, label = { Text("Поиск продукта") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
            items(bundle.data?.forbiddenFoods.orEmpty().filter { q.isBlank() || it.nameRu.contains(q, true) }.sortedByDescending { danger(it.dangerLevel) }) { f ->
                val c = when (f.dangerLevel) { "critical", "high" -> Danger; "medium" -> Warning; else -> Color.Gray }
                SectionCard(f.nameRu, action = { Chip(when (f.dangerLevel) { "critical" -> "Смертельно опасно"; "high" -> "Высокая опасность"; "medium" -> "Опасно"; else -> "Осторожно" }, c) }) {
                    f.toxicAgent?.let { Text("Токсичное вещество: $it", style = MaterialTheme.typography.bodySmall) }
                    f.symptomsRu?.let { Text("Симптомы: $it", style = MaterialTheme.typography.bodySmall) }
                    f.actionRu?.let { Text("Что делать: $it", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium) }
                }
            }
        }
    }
}
private fun danger(l: String) = when (l) { "critical" -> 4; "high" -> 3; "medium" -> 2; else -> 1 }
