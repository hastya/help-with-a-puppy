package ru.helpwithapet.app.ui.screens

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.Routes
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.notify.MedReminders
import ru.helpwithapet.app.notify.Notifier
import ru.helpwithapet.app.ui.components.*
import ru.helpwithapet.app.ui.theme.Danger
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** M-10 «Сегодня»: дела по всем питомцам — лекарства, прививки на неделю, кормления, взвешивание */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TodayScreen(nav: NavHostController) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val today = rememberLoad { app.api.today() }
    val inbox = rememberLoad { app.api.notifications(null, 1) }
    // Android 13+: разрешение на уведомления запрашиваем на главном экране (после онбординга, ТЗ §2.11)
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) {
        // Онбординг мог быть прерван (приложение закрыли) — возвращаем пользователя к нему
        if (runCatching { !app.api.me().onboardingCompleted }.getOrDefault(false)) { nav.navigate(Routes.ONBOARDING) { popUpTo(0) }; return@LaunchedEffect }
        if (Build.VERSION.SDK_INT >= 33 && !Notifier.canNotify(ctx)) perm.launch(Manifest.permission.POST_NOTIFICATIONS)
        app.cache.refresh(app.api)
        MedReminders.scheduleAll(ctx)
    }
    Scaffold(
        topBar = {
            TopAppBar(title = {
                Column {
                    Text("Сегодня", fontWeight = FontWeight.SemiBold)
                    Text(LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, d MMMM", Locale("ru"))), style = MaterialTheme.typography.bodySmall)
                }
            }, actions = {
                BadgedBox(badge = { inbox.data?.unread?.takeIf { it > 0 }?.let { Badge { Text("$it") } } }) {
                    IconButton(onClick = { nav.navigate(Routes.NOTIFICATIONS) }) { Icon(Icons.Filled.Notifications, "Уведомления") }
                }
            })
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(onClick = { nav.navigate(Routes.SOS) }, containerColor = Danger, contentColor = androidx.compose.ui.graphics.Color.White,
                icon = { Icon(Icons.Filled.LocalHospital, null) }, text = { Text("SOS") })
        },
    ) { p ->
        LoadBox(today) { t ->
            if (t.pets.isEmpty()) {
                EmptyView("Добавьте питомца, чтобы получить календарь здоровья и план воспитания") { Button(onClick = { nav.navigate(Routes.PET_NEW) }) { Text("Добавить питомца") } }
                return@LoadBox
            }
            LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(t.pets, key = { it.pet.id }) { tp ->
                    if (app.prefs.activePetId == null) app.prefs.activePetId = tp.pet.id
                    SectionCard {
                        Row(Modifier.clickable { nav.navigate(Routes.pet(tp.pet.id)) }, verticalAlignment = Alignment.CenterVertically) {
                            Avatar(tp.pet.name)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(tp.pet.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                Text("${tp.pet.breed ?: ""} · ${ageText(tp.pet.ageMonths)} · ${fmtKg(tp.pet.currentWeightKg)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Chip(STAGE_RU[tp.pet.lifeStage] ?: tp.pet.lifeStage)
                        }
                        HorizontalDivider()
                        // Лекарства
                        if (tp.medications.isEmpty()) Text("Лекарств на сегодня нет", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        tp.medications.forEach { m ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Filled.Medication, null, tint = if (m.isCritical) Danger else MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.width(8.dp))
                                Column(Modifier.weight(1f)) {
                                    Text("${fmtTime(m.scheduledAt)}  ${m.name ?: ""}", fontWeight = FontWeight.Medium)
                                    Text(m.dose + if (m.isCritical) " · критично" else "", style = MaterialTheme.typography.bodySmall)
                                }
                                if (m.status == "pending" || m.status == "snoozed") {
                                    FilledTonalButton(onClick = { scope.launch { runCatching { app.api.markAdministration(tp.pet.id, m.id, AdmMark("done")) }; today.reload() } }) { Text("Дано") }
                                } else Chip(STATUS_RU[m.status] ?: m.status, statusColor(m.status))
                            }
                        }
                        // Кормление
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.Restaurant, null, tint = MaterialTheme.colorScheme.secondary)
                            Spacer(Modifier.width(8.dp))
                            Text("Кормления: ${tp.feeding.done} из ${tp.feeding.planned}" + (tp.feeding.gramsPerMeal?.let { " · по ${it.toInt()} г" } ?: ""), Modifier.weight(1f))
                            TextButton(onClick = { scope.launch { runCatching { app.api.feeding(tp.pet.id, FeedingReq(tp.feeding.gramsPerMeal)) }; today.reload() } }) { Text("Покормил") }
                        }
                        tp.vaccinations.forEach { v ->
                            Row(Modifier.clickable { nav.navigate(Routes.vacc(tp.pet.id)) }, verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Filled.Vaccines, null, tint = statusColor(v.status)); Spacer(Modifier.width(8.dp))
                                Text("${v.title} — ${fmtDate(v.plannedDate)}", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                                Chip(STATUS_RU[v.status] ?: v.status, statusColor(v.status))
                            }
                        }
                        if (tp.weighDue) Row(Modifier.clickable { nav.navigate(Routes.weight(tp.pet.id)) }, verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.MonitorWeight, null, tint = MaterialTheme.colorScheme.tertiary); Spacer(Modifier.width(8.dp)); Text("Пора взвесить питомца", Modifier.weight(1f)); Icon(Icons.Filled.ChevronRight, null)
                        }
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { nav.navigate(Routes.SYMPTOMS) }, Modifier.weight(1f)) { Text("Симптомы") }
                        OutlinedButton(onClick = { nav.navigate(Routes.STOPLIST) }, Modifier.weight(1f)) { Text("Стоп-лист еды") }
                    }
                }
            }
        }
    }
}

@Composable
fun Avatar(name: String, size: Int = 48) {
    Box(Modifier.size(size.dp).clip(CircleShape).then(Modifier), contentAlignment = Alignment.Center) {
        Surface(color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.fillMaxSize()) {}
        Text(name.take(1).uppercase(), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onPrimaryContainer)
    }
}

/**
 * M-20 Список питомцев.
 * v0.2.0 (этап 4.7): в списке показываются фото питомцев (RemoteAvatar, AvatarViews.kt); буква — если фото нет.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PetsScreen(nav: NavHostController) {
    val app = HwpApp.instance
    val pets = rememberLoad { app.api.pets() }
    val avatars = rememberLoad { app.api.petsAvatars() }
    Scaffold(topBar = { TopBar("Питомцы") }, floatingActionButton = {
        FloatingActionButton(onClick = { nav.navigate(Routes.PET_NEW) }) { Icon(Icons.Filled.Add, "Добавить питомца") }
    }) { p ->
        LoadBox(pets) { list ->
            if (list.isEmpty()) EmptyView("Питомцев пока нет") { Button(onClick = { nav.navigate(Routes.PET_NEW) }) { Text("Добавить питомца") } }
            else LazyColumn(Modifier.padding(p), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(list, key = { it.id }) { pet ->
                    ElevatedCard(onClick = { app.prefs.activePetId = pet.id; nav.navigate(Routes.pet(pet.id)) }, modifier = Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            RemoteAvatar(avatars.data?.firstOrNull { it.id == pet.id }?.avatarUrl, pet.name); Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(pet.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                Text("${pet.breed?.nameRu ?: ""} · ${ageText(pet.ageMonths)}", style = MaterialTheme.typography.bodySmall)
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Chip(STAGE_RU[pet.lifeStage] ?: pet.lifeStage)
                                Spacer(Modifier.height(4.dp)); Text(fmtKg(pet.currentWeightKg), style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
    }
}

/** M-21 Добавление питомца: кличка, порода (поиск по справочнику), дата рождения, пол, вес, активность */
@Composable
fun PetCreateScreen(onBack: () -> Unit, onCreated: (String) -> Unit) {
    val app = HwpApp.instance
    var name by remember { mutableStateOf("") }
    var q by remember { mutableStateOf("") }
    var breed by remember { mutableStateOf<BreedShort?>(null) }
    var birth by remember { mutableStateOf(LocalDate.now().minusMonths(3).toString()) }
    var sex by remember { mutableStateOf("male") }
    var weight by remember { mutableStateOf("") }
    var activity by remember { mutableStateOf("medium") }
    var neutered by remember { mutableStateOf(false) }
    var vaccDone by remember { mutableStateOf(true) }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val breeds = rememberLoad(q) { if (q.length >= 2) app.api.breeds(q) else emptyList() }
    val scope = rememberCoroutineScope()
    var showDate by remember { mutableStateOf(false) }
    Scaffold(topBar = { TopBar("Новый питомец", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(name, { name = it }, label = { Text("Кличка *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            if (breed == null) {
                OutlinedTextField(q, { q = it }, label = { Text("Порода * (начните вводить, или «метис»)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                breeds.data?.take(8)?.forEach { b ->
                    ListItem(headlineContent = { Text(b.nameRu) }, supportingContent = { Text("${SIZE_RU[b.sizeClass] ?: ""} · ${b.nameEn ?: ""}") }, modifier = Modifier.clickable { breed = b })
                }
            } else {
                InputChip(selected = true, onClick = { breed = null }, label = { Text(breed!!.nameRu) }, trailingIcon = { Icon(Icons.Filled.Close, "Сменить") })
            }
            OutlinedButton(onClick = { showDate = true }, Modifier.fillMaxWidth()) { Text("Дата рождения: ${fmtDate(birth)}") }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(sex == "male", { sex = "male" }, { Text("Мальчик") }); FilterChip(sex == "female", { sex = "female" }, { Text("Девочка") })
            }
            OutlinedTextField(weight, { weight = it.replace(',', '.') }, label = { Text("Текущий вес, кг *") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
            Text("Активность", style = MaterialTheme.typography.labelLarge)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("low" to "Низкая", "medium" to "Средняя", "high" to "Высокая").forEach { (k, v) -> FilterChip(activity == k, { activity = k }, { Text(v) }) }
            }
            CheckRow(neutered, { neutered = it }, "Стерилизован(а)")
            CheckRow(vaccDone, { vaccDone = it }, "Прививки по возрасту уже сделаны (прошедшие события отметить выполненными)")
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(enabled = !busy, modifier = Modifier.fillMaxWidth().height(50.dp), onClick = {
                val w = weight.toDoubleOrNull()
                if (name.isBlank() || breed == null || w == null || w <= 0 || w > 120) { err = "Проверьте кличку, породу и вес"; return@Button }
                busy = true
                scope.launch {
                    try {
                        val pet = app.api.createPet(PetInput(name.trim(), breed!!.id, birth, sex, w, neutered, activity, pastVaccinationsDone = vaccDone))
                        app.prefs.activePetId = pet.id; onCreated(pet.id)
                    } catch (e: Exception) { err = e.userMessage() }
                    busy = false
                }
            }) { Text("Сохранить") }
            Text("После сохранения мы построим календарь прививок и обработок, норму веса и план дрессировки.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
    if (showDate) DateDialog(birth, { showDate = false }) { birth = it; showDate = false }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateDialog(initial: String, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val initMs = runCatching { LocalDate.parse(initial.take(10)).toEpochDay() * 86_400_000 }.getOrNull()
    val st = rememberDatePickerState(initialSelectedDateMillis = initMs)
    DatePickerDialog(onDismissRequest = onDismiss, confirmButton = {
        TextButton(onClick = { st.selectedDateMillis?.let { onPick(LocalDate.ofEpochDay(it / 86_400_000).toString()) } }) { Text("OK") }
    }, dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }) { DatePicker(st) }
}

/**
 * M-22 Карточка питомца (хаб): основное, вес относительно нормы, особенности породы, переходы в разделы.
 * v0.2.0 (этап 4.7): фото питомца — нажатие на аватар открывает «Выбрать фото / Удалить» (EditableAvatar, AvatarViews.kt);
 * для «помощника» (role = caretaker) фото только просматривается.
 */
@Composable
fun PetHubScreen(id: String, nav: NavHostController) {
    val app = HwpApp.instance
    val pet = rememberLoad(id) { app.api.pet(id) }
    LaunchedEffect(id) { app.prefs.activePetId = id }
    Scaffold(topBar = { TopBar(pet.data?.name ?: "Питомец", { nav.popBackStack() }) }) { p ->
        LoadBox(pet) { pt ->
            Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SectionCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        EditableAvatar(
                            pt.name, 56, canEdit = pt.role != "caretaker",
                            load = { app.api.petAvatar(id).avatarUrl },
                            upload = { app.api.setPetAvatar(id, it).avatarUrl },
                            remove = { app.api.deletePetAvatar(id) },
                        ); Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(pt.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                            Text(pt.breed?.nameRu ?: "", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { Chip(STAGE_RU[pt.lifeStage] ?: ""); Chip(SIZE_RU[pt.sizeClass] ?: "", MaterialTheme.colorScheme.primary); Chip(if (pt.sex == "male") "Мальчик" else "Девочка", MaterialTheme.colorScheme.tertiary) }
                    KV("Возраст", ageText(pt.ageMonths)); KV("Дата рождения", fmtDate(pt.birthDate))
                    KV("Текущий вес", fmtKg(pt.currentWeightKg)); KV("Норма для возраста (медиана)", fmtKg(pt.norm?.p50))
                    pt.weightStatus?.let { ws ->
                        val pct = ws.deviationPct?.let { String.format(Locale("ru"), "%+.0f%%", it) } ?: ""
                        Row { Text("Статус веса", Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant); Chip(zoneText(ws.zone) + " $pct", statusColor(ws.zone ?: "")) }
                    }
                    KV("Стерилизация", if (pt.isNeutered) "Да" else "Нет"); KV("Чип", pt.chipNumber)
                }
                val sections = listOf(
                    Triple("Вес и рост", Icons.Filled.MonitorWeight, Routes.weight(id)), Triple("Прививки и обработки", Icons.Filled.Vaccines, Routes.vacc(id)),
                    Triple("Лекарства", Icons.Filled.Medication, Routes.meds(id)), Triple("Питание", Icons.Filled.Restaurant, Routes.nutrition(id)),
                    Triple("Дрессировка", Icons.Filled.School, Routes.training(id)),
                )
                sections.chunked(2).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        row.forEach { (t, ic, r) ->
                            ElevatedCard(onClick = { nav.navigate(r) }, modifier = Modifier.weight(1f).height(84.dp)) {
                                Column(Modifier.padding(12.dp)) { Icon(ic, null, tint = MaterialTheme.colorScheme.primary); Spacer(Modifier.height(6.dp)); Text(t, fontWeight = FontWeight.Medium) }
                            }
                        }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
                pt.breed?.healthRisks?.takeIf { it.isNotEmpty() }?.let { risks ->
                    SectionCard("Особенности породы") {
                        risks.forEach { r ->
                            Text(r.title, fontWeight = FontWeight.SemiBold)
                            r.problemsRu?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                            r.adviceRu?.let { Text("Совет: $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.secondary) }
                        }
                        MedDisclaimer()
                    }
                }
            }
        }
    }
}

fun zoneText(z: String?) = when (z) {
    "ok" -> "В норме"; "under" -> "Ниже нормы"; "critical_under" -> "Значительно ниже нормы"; "over" -> "Выше нормы"; "obese" -> "Ожирение"; else -> "—"
}
