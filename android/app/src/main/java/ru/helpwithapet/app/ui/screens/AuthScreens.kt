package ru.helpwithapet.app.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import ru.helpwithapet.app.BuildConfig
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.R
import ru.helpwithapet.app.data.*
import ru.helpwithapet.app.notify.PollWorker
import ru.helpwithapet.app.push.PushRegistrar
import ru.helpwithapet.app.ui.components.*

/** Временное хранение кодов восстановления между экранами (не сохраняются на устройстве!) */
object RecoveryHolder { var codes: List<String>? = null }

/** M-01 Приветствие */
@Composable
fun WelcomeScreen(onStart: () -> Unit, onServer: () -> Unit) {
    Column(Modifier.fillMaxSize().systemBarsPadding().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Image(painterResource(R.drawable.ic_paw), null, Modifier.size(140.dp))
        Text("Help with a pet", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text("Здоровье, питание и воспитание вашей собаки — в одном приложении", textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(24.dp))
        listOf("Календарь прививок и обработок по возрасту", "Напоминания о лекарствах, даже без интернета", "Норма веса и расчёт порций под породу", "План дрессировки и советы кинолога", "SOS: симптомы и ближайшие клиники 24/7").forEach {
            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp)) { Text("•  ", color = MaterialTheme.colorScheme.primary); Text(it) }
        }
        Spacer(Modifier.height(32.dp))
        Button(onClick = onStart, Modifier.fillMaxWidth().height(52.dp)) { Text("Начать") }
        TextButton(onClick = onServer) { Text("Адрес сервера: ${HwpApp.instance.prefs.serverUrl.removeSuffix("api/v1/")}", style = MaterialTheme.typography.bodySmall) }
    }
}

/**
 * Настройка адреса сервера. На этапе разработки сервер — локальный ПК:
 * эмулятор: 10.0.2.2:3001; телефон в той же Wi‑Fi сети: IP компьютера, например 192.168.1.10:3001.
 */
@Composable
fun ServerScreen(onBack: () -> Unit) {
    val app = HwpApp.instance
    var url by remember { mutableStateOf(app.prefs.serverUrl) }
    var status by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Scaffold(topBar = { TopBar("Адрес сервера", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(url, { url = it }, label = { Text("URL API") }, modifier = Modifier.fillMaxWidth(), singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
            Text("Эмулятор Android: http://10.0.2.2:3001\nТелефон в той же Wi‑Fi сети, что и ПК: http://<IP компьютера>:3001\nОблачный сервер: https://api.<ваш-домен>", style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("http://10.0.2.2:3001", BuildConfig.API_BASE_URL.removeSuffix("api/v1/")).distinct().forEach { s -> AssistChip(onClick = { url = s }, label = { Text(s.removePrefix("http://").removePrefix("https://")) }) }
            }
            Button(onClick = {
                app.prefs.serverUrl = url; app.client.rebuild(); url = app.prefs.serverUrl; status = "Проверяем…"
                scope.launch { status = try { app.api.appConfig(BuildConfig.STORE); "Сервер доступен" } catch (e: Exception) { e.userMessage() } }
            }, Modifier.fillMaxWidth()) { Text("Сохранить и проверить") }
            status?.let { Text(it, color = if (it == "Сервер доступен") ru.helpwithapet.app.ui.theme.Ok else MaterialTheme.colorScheme.error) }
        }
    }
}

/**
 * M-02 Ввод e-mail.
 * v0.2.0 (этап 4.1): если на этом устройстве уже есть токен «доверенного устройства» для этого e-mail, вход выполняется без кода
 * (POST /auth/trusted/login). Если доверие истекло или отозвано (401) — токен стирается и идёт обычный вход по коду.
 * Ответ /auth/otp/request содержит isNewUser — по нему OtpScreen решает, показывать ли согласия.
 */
@Composable
fun EmailScreen(onBack: () -> Unit, onSent: (String) -> Unit, onLoggedIn: (needOnboarding: Boolean) -> Unit, onRecovery: () -> Unit, onServer: () -> Unit) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    var email by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Scaffold(topBar = { TopBar("Вход", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Введите e-mail — мы пришлём код для входа. Пароль не нужен.")
            OutlinedTextField(email, { email = it.trim() }, label = { Text("E-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(enabled = !busy && email.contains("@") && email.contains("."), onClick = {
                busy = true; err = null
                scope.launch {
                    try {
                        val trusted = app.prefs.trustToken
                        if (trusted != null && app.prefs.trustEmail.equals(email, ignoreCase = true)) {
                            try {
                                val t = app.api.trustedLogin(TrustedLoginReq(email, trusted, app.deviceInfo()))
                                app.prefs.accessToken = t.accessToken; app.prefs.refreshToken = t.refreshToken
                                t.trustToken?.let { app.prefs.saveTrust(email, it) }
                                PollWorker.schedule(ctx); PushRegistrar.register(ctx)
                                busy = false
                                onLoggedIn(!t.onboardingCompleted)
                                return@launch
                            } catch (e: retrofit2.HttpException) {
                                if (e.code() == 401) app.prefs.clearTrust()   // истекло/отозвано → обычный вход по коду
                            } catch (_: java.io.IOException) { }
                        }
                        val r = app.api.otpRequest(OtpRequest(email, app.prefs.installId))
                        ConsentHolder.reset(); ConsentHolder.isNew = r.isNewUser
                        onSent(email)
                    } catch (e: Exception) { err = e.userMessage() }
                    busy = false
                }
            }, modifier = Modifier.fillMaxWidth().height(50.dp)) { Text(if (busy) "Входим…" else "Продолжить") }
            Text("Вход через Яндекс ID, VK ID и Google появится в следующих версиях.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = onRecovery) { Text("Нет доступа к почте? Войти по коду восстановления") }
            TextButton(onClick = onServer) { Text("Настроить адрес сервера") }
            TextButton(onClick = { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(app.prefs.serverUrl.removeSuffix("api/v1/") + "privacy"))) }) { Text("Политика конфиденциальности") }
        }
    }
}

/**
 * Состояние входа между экранами e-mail и кода.
 * v0.2.0: isNew — признак «новый пользователь» из ответа /auth/otp/request (по умолчанию true: безопаснее показать согласия).
 */
object ConsentHolder {
    var terms = false; var privacy = false; var marketing = false; var analytics = false
    var isNew = true
    fun reset() { terms = false; privacy = false; marketing = false; analytics = false; isNew = true }
    fun list() = buildList { if (terms) add("terms"); if (privacy) add("privacy"); if (marketing) add("marketing"); if (analytics) add("analytics") }
}

/**
 * M-03 Ввод кода из письма (6 цифр, 5 минут, 5 попыток).
 * v0.2.0 (этап 4.1): новому пользователю показываются 4 согласия (2 обязательных), существующему — только подсказка
 * (изменить e-mail / написать в поддержку, если сервер отдаёт flags.supportEmail). После входа устройство помечается доверенным.
 */
@Composable
fun OtpScreen(email: String, onBack: () -> Unit, onDone: (needOnboarding: Boolean) -> Unit) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    val isNew = ConsentHolder.isNew
    var code by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var resendIn by remember { mutableIntStateOf(60) }
    var terms by remember { mutableStateOf(false) }
    var privacy by remember { mutableStateOf(false) }
    var marketing by remember { mutableStateOf(false) }
    var analytics by remember { mutableStateOf(false) }
    val cfg = rememberLoad { app.api.appConfig(BuildConfig.STORE) }
    val supportEmail = cfg.data?.flags?.get("supportEmail")?.jsonPrimitive?.contentOrNull
    val scope = rememberCoroutineScope()
    LaunchedEffect(resendIn) { if (resendIn > 0) { delay(1000); resendIn-- } }
    Scaffold(topBar = { TopBar("Код из письма", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Мы отправили 6-значный код на $email. Код действует 5 минут.")
            OutlinedTextField(code, { if (it.length <= 6 && it.all(Char::isDigit)) code = it }, label = { Text("Код") }, singleLine = true,
                textStyle = LocalTextStyle.current.copy(fontSize = 24.sp, letterSpacing = 8.sp, fontFamily = FontFamily.Monospace),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword), modifier = Modifier.fillMaxWidth())
            if (isNew) {
                Text("Для нового аккаунта необходимо согласие:", style = MaterialTheme.typography.labelLarge)
                CheckRow(terms, { terms = it }, "Принимаю пользовательское соглашение (оферту) *")
                CheckRow(privacy, { privacy = it }, "Даю согласие на обработку персональных данных по политике конфиденциальности *")
                CheckRow(marketing, { marketing = it }, "Хочу получать новости и полезные советы (push)")
                CheckRow(analytics, { analytics = it }, "Разрешаю сбор анонимной статистики использования")
                Text("* обязательно при первой регистрации", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                Text("Этот e-mail уже зарегистрирован — введите код из письма. Если нет доступа к почте, измените e-mail или обратитесь в поддержку.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = onBack) { Text("Изменить e-mail") }
                    if (supportEmail != null) OutlinedButton(onClick = {
                        ctx.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$supportEmail")).putExtra(Intent.EXTRA_SUBJECT, "Help with a pet: вход в аккаунт"))
                    }) { Text("Написать в поддержку") }
                }
            }
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(enabled = !busy && code.length == 6 && (!isNew || (terms && privacy)), modifier = Modifier.fillMaxWidth().height(50.dp), onClick = {
                busy = true; err = null
                scope.launch {
                    try {
                        val consents = if (isNew) buildList { if (terms) add("terms"); if (privacy) add("privacy"); if (marketing) add("marketing"); if (analytics) add("analytics") } else emptyList()
                        val t = app.api.otpVerify(OtpVerify(email, code, consents, app.deviceInfo()))
                        app.prefs.accessToken = t.accessToken; app.prefs.refreshToken = t.refreshToken
                        runCatching { app.api.trust(TrustReq(app.prefs.installId)) }.onSuccess { app.prefs.saveTrust(email, it.trustToken) }
                        PollWorker.schedule(ctx); PushRegistrar.register(ctx)
                        onDone(!t.onboardingCompleted)
                    } catch (e: Exception) { err = e.userMessage() }
                    busy = false
                }
            }) { Text("Войти") }
            TextButton(enabled = resendIn == 0, onClick = {
                scope.launch { try { app.api.otpRequest(OtpRequest(email, app.prefs.installId)); resendIn = 60 } catch (e: Exception) { err = e.userMessage() } }
            }) { Text(if (resendIn > 0) "Отправить код повторно через $resendIn с" else "Отправить код повторно") }
        }
    }
}

@Composable
fun CheckRow(checked: Boolean, onChange: (Boolean) -> Unit, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(checked, onChange); Text(text, style = MaterialTheme.typography.bodyMedium) }
}

/** Вход по одноразовому коду восстановления (если нет доступа к почте) */
@Composable
fun RecoveryLoginScreen(onBack: () -> Unit, onDone: () -> Unit) {
    val app = HwpApp.instance
    val ctx = LocalContext.current
    var email by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var err by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Scaffold(topBar = { TopBar("Код восстановления", onBack) }) { p ->
        Column(Modifier.padding(p).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(email, { email = it.trim() }, label = { Text("E-mail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(code, { code = it.uppercase() }, label = { Text("Код вида XXXX-XXXX") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(onClick = {
                scope.launch {
                    try {
                        val t = app.api.recoveryLogin(RecoveryLogin(email, code, app.deviceInfo()))
                        app.prefs.accessToken = t.accessToken; app.prefs.refreshToken = t.refreshToken; PollWorker.schedule(ctx); onDone()
                    } catch (e: Exception) { err = e.userMessage() }
                }
            }, Modifier.fillMaxWidth()) { Text("Войти") }
        }
    }
}

/** M-04..M-06 Онбординг: опыт, цели, профиль (ФИО, год рождения 18+, регион) */
@Composable
fun OnboardingScreen(onDone: (List<String>?) -> Unit) {
    val app = HwpApp.instance
    var step by remember { mutableIntStateOf(0) }
    var exp by remember { mutableStateOf("basic") }
    val goals = remember { mutableStateListOf("basic") }
    var first by remember { mutableStateOf("") }
    var last by remember { mutableStateOf("") }
    var year by remember { mutableStateOf("") }
    var region by remember { mutableStateOf("sverdlovsk") }
    var err by remember { mutableStateOf<String?>(null) }
    val regions = rememberLoad { app.api.regions() }
    val scope = rememberCoroutineScope()
    Scaffold(topBar = { TopBar("Знакомство · шаг ${step + 1} из 3") }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            LinearProgressIndicator(progress = { (step + 1) / 3f }, Modifier.fillMaxWidth())
            when (step) {
                0 -> {
                    Text("Ваш опыт с собаками", style = MaterialTheme.typography.titleLarge)
                    listOf("none" to "Первая собака", "basic" to "Был опыт", "experienced" to "Опытный владелец", "professional" to "Профессионал (кинолог, заводчик)").forEach { (k, v) ->
                        Row(verticalAlignment = Alignment.CenterVertically) { RadioButton(exp == k, { exp = k }); Text(v) }
                    }
                }
                1 -> {
                    Text("Что для вас важно?", style = MaterialTheme.typography.titleLarge)
                    listOf("basic" to "Базовые команды", "socialization" to "Социализация", "behavior" to "Исправление поведения", "health" to "Здоровье и уход", "sport" to "Спорт и активность").forEach { (k, v) ->
                        CheckRow(k in goals, { if (it) goals.add(k) else goals.remove(k) }, v)
                    }
                }
                else -> {
                    Text("О вас", style = MaterialTheme.typography.titleLarge)
                    OutlinedTextField(first, { first = it }, label = { Text("Имя *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(last, { last = it }, label = { Text("Фамилия *") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(year, { if (it.length <= 4 && it.all(Char::isDigit)) year = it }, label = { Text("Год рождения * (18+)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                    Text("Регион (для сезона клещей и клиник)", style = MaterialTheme.typography.labelLarge)
                    regions.data?.forEach { r -> Row(verticalAlignment = Alignment.CenterVertically) { RadioButton(region == r.code, { region = r.code }); Text(r.nameRu) } }
                    Text("ФИО хранится в зашифрованном виде и не передаётся третьим лицам.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            err?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (step > 0) OutlinedButton(onClick = { step-- }) { Text("Назад") }
                Button(modifier = Modifier.weight(1f), onClick = {
                    if (step < 2) { step++; return@Button }
                    val y = year.toIntOrNull()
                    if (first.isBlank() || last.isBlank() || y == null) { err = "Заполните обязательные поля"; return@Button }
                    scope.launch {
                        try { onDone(app.api.onboarding(OnboardingReq(first.trim(), last.trim(), y, exp, goals.toList(), region)).recoveryCodes) } catch (e: Exception) { err = e.userMessage() }
                    }
                }) { Text(if (step < 2) "Далее" else "Готово") }
            }
        }
    }
}

/** M-07 Коды восстановления: показываются один раз, пользователь должен их сохранить */
@Composable
fun RecoveryCodesScreen(onDone: () -> Unit) {
    val codes = RecoveryHolder.codes.orEmpty()
    val ctx = LocalContext.current
    var saved by remember { mutableStateOf(false) }
    Scaffold(topBar = { TopBar("Коды восстановления") }) { p ->
        Column(Modifier.padding(p).padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Сохраните эти коды в надёжном месте. Каждый код можно использовать один раз для входа без доступа к почте. Больше мы их не покажем.")
            SectionCard { codes.chunked(2).forEach { row -> Row { row.forEach { Text(it, fontFamily = FontFamily.Monospace, fontSize = 18.sp, modifier = Modifier.weight(1f)) } } } }
            OutlinedButton(onClick = {
                (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("codes", codes.joinToString("\n")))
            }, Modifier.fillMaxWidth()) { Text("Скопировать") }
            CheckRow(saved, { saved = it }, "Я сохранил(а) коды")
            Button(enabled = saved, onClick = { RecoveryHolder.codes = null; onDone() }, modifier = Modifier.fillMaxWidth()) { Text("Продолжить") }
        }
    }
}
