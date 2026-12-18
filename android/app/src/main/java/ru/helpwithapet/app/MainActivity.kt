package ru.helpwithapet.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Pets
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import ru.helpwithapet.app.ui.screens.*
import ru.helpwithapet.app.ui.theme.HwpTheme

/**
 * Единственная Activity. Навигация — Navigation Compose.
 * Стартовый маршрут: есть refresh-токен → «main», иначе → «welcome».
 * Диплинки hwp://... (из уведомлений и инсайтов отчёта) обрабатываются в [handleDeeplink].
 * v0.2.0 (этап 4.1): EmailScreen получил onLoggedIn — вход по «доверенному устройству» без кода из письма.
 * v0.2.0 (этап 4.2): на главных вкладках показывается LegalGate — повторное подтверждение новых версий соглашений (ui/screens/LegalGate.kt).
 */
class MainActivity : ComponentActivity() {
    private var pendingLink by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        pendingLink = intent?.data?.toString() ?: intent?.getStringExtra("open")?.let { "hwp://$it" }
        val app = HwpApp.instance
        setContent {
            var theme by androidx.compose.runtime.remember { mutableStateOf(app.prefs.themeMode) }
            HwpTheme(theme) {
                val nav = rememberNavController()
                val loggedOut by app.loggedOut.collectAsState()
                LaunchedEffect(loggedOut) {
                    if (loggedOut > 0) nav.navigate(Routes.WELCOME) { popUpTo(0) }
                }
                LaunchedEffect(pendingLink) {
                    val l = pendingLink ?: return@LaunchedEffect
                    if (app.prefs.isLoggedIn) handleDeeplink(nav, l)
                    pendingLink = null
                }
                AppNav(nav, start = if (app.prefs.isLoggedIn) Routes.MAIN else Routes.WELCOME, onTheme = { theme = it; app.prefs.themeMode = it })
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pendingLink = intent.data?.toString() ?: intent.getStringExtra("open")?.let { "hwp://$it" }
    }

    private fun handleDeeplink(nav: NavHostController, link: String) {
        val pet = HwpApp.instance.prefs.activePetId
        val path = link.removePrefix("hwp://")
        when {
            path.startsWith("notifications") -> nav.navigate(Routes.NOTIFICATIONS)
            path.startsWith("health/symptoms") || path.startsWith("sos") -> nav.navigate(Routes.SOS)
            pet == null -> Unit
            path.startsWith("health/weight") -> nav.navigate(Routes.weight(pet))
            path.startsWith("health/vacc") -> nav.navigate(Routes.vacc(pet))
            path.startsWith("health/meds") -> nav.navigate(Routes.meds(pet))
            path.startsWith("nutrition") -> nav.navigate(Routes.nutrition(pet))
            path.startsWith("training") -> nav.navigate(Routes.training(pet))
        }
    }
}

/** Маршруты навигации */
object Routes {
    const val WELCOME = "welcome"; const val SERVER = "server"; const val EMAIL = "email"; const val OTP = "otp/{email}"; const val RECOVERY_LOGIN = "recovery_login"
    const val ONBOARDING = "onboarding"; const val RECOVERY_CODES = "recovery_codes"; const val MAIN = "main"
    const val HOME = "home"; const val PETS = "pets"; const val REPORTS = "reports"; const val SETTINGS = "settings"
    const val PET_NEW = "pet_new"; const val PET = "pet/{id}"; const val SOS = "sos"; const val SYMPTOMS = "symptoms"; const val STOPLIST = "stoplist"
    const val NOTIFICATIONS = "notifications"; const val SUPPORT = "support"
    fun otp(email: String) = "otp/${android.net.Uri.encode(email)}"
    fun pet(id: String) = "pet/$id"
    fun weight(id: String) = "pet/$id/weight"; fun vacc(id: String) = "pet/$id/vacc"; fun meds(id: String) = "pet/$id/meds"
    fun nutrition(id: String) = "pet/$id/nutrition"; fun training(id: String) = "pet/$id/training"
}

private val tabs = listOf(
    Triple(Routes.HOME, "Главная", Icons.Filled.Home), Triple(Routes.PETS, "Питомцы", Icons.Filled.Pets),
    Triple(Routes.REPORTS, "Отчётность", Icons.Filled.BarChart), Triple(Routes.SETTINGS, "Настройки", Icons.Filled.Settings),
)

@Composable
fun AppNav(nav: NavHostController, start: String, onTheme: (String) -> Unit) {
    val entry by nav.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val showBar = route in tabs.map { it.first }
    Scaffold(bottomBar = {
        if (showBar) NavigationBar {
            tabs.forEach { (r, label, icon) ->
                NavigationBarItem(selected = route == r, onClick = { nav.navigate(r) { popUpTo(Routes.HOME) { saveState = true }; launchSingleTop = true; restoreState = true } },
                    icon = { Icon(icon, label) }, label = { Text(label) })
            }
        }
    }) { pad ->
        if (showBar) LegalGate()
        val back: () -> Unit = { nav.popBackStack() }
        NavHost(nav, startDestination = if (start == Routes.MAIN) Routes.HOME else start, modifier = Modifier.padding(bottom = if (showBar) pad.calculateBottomPadding() else androidx.compose.ui.unit.Dp(0f))) {
            composable(Routes.WELCOME) { WelcomeScreen(onStart = { nav.navigate(Routes.EMAIL) }, onServer = { nav.navigate(Routes.SERVER) }) }
            composable(Routes.SERVER) { ServerScreen(back) }
            composable(Routes.EMAIL) {
                EmailScreen(back,
                    onSent = { nav.navigate(Routes.otp(it)) },
                    onLoggedIn = { needOnboarding -> nav.navigate(if (needOnboarding) Routes.ONBOARDING else Routes.HOME) { popUpTo(0) } },
                    onRecovery = { nav.navigate(Routes.RECOVERY_LOGIN) },
                    onServer = { nav.navigate(Routes.SERVER) })
            }
            composable(Routes.OTP) { e ->
                OtpScreen(e.arguments?.getString("email") ?: "", back, onDone = { needOnboarding ->
                    nav.navigate(if (needOnboarding) Routes.ONBOARDING else Routes.HOME) { popUpTo(0) }
                })
            }
            composable(Routes.RECOVERY_LOGIN) { RecoveryLoginScreen(back) { nav.navigate(Routes.HOME) { popUpTo(0) } } }
            composable(Routes.ONBOARDING) { OnboardingScreen(onDone = { codes -> RecoveryHolder.codes = codes; nav.navigate(if (codes.isNullOrEmpty()) Routes.PET_NEW else Routes.RECOVERY_CODES) { popUpTo(0) } }) }
            composable(Routes.RECOVERY_CODES) { RecoveryCodesScreen { nav.navigate(Routes.PET_NEW) { popUpTo(0) } } }

            composable(Routes.HOME) { TodayScreen(nav) }
            composable(Routes.PETS) { PetsScreen(nav) }
            composable(Routes.REPORTS) { ReportsScreen(nav) }
            composable(Routes.SETTINGS) { SettingsScreen(nav, onTheme) }

            composable(Routes.PET_NEW) { PetCreateScreen(onBack = { if (!nav.popBackStack()) nav.navigate(Routes.HOME) { popUpTo(0) } }) { id -> nav.navigate(Routes.pet(id)) { popUpTo(Routes.HOME) } } }
            composable(Routes.PET) { e -> PetHubScreen(e.arguments!!.getString("id")!!, nav) }
            composable("pet/{id}/weight") { e -> WeightScreen(e.arguments!!.getString("id")!!, back) }
            composable("pet/{id}/vacc") { e -> VaccinationsScreen(e.arguments!!.getString("id")!!, back) }
            composable("pet/{id}/meds") { e -> MedsScreen(e.arguments!!.getString("id")!!, back) }
            composable("pet/{id}/nutrition") { e -> NutritionScreen(e.arguments!!.getString("id")!!, back) }
            composable("pet/{id}/training") { e -> TrainingScreen(e.arguments!!.getString("id")!!, back) }

            composable(Routes.SOS) { SosScreen(nav) }
            composable(Routes.SYMPTOMS) { SymptomScreen(back) }
            composable(Routes.STOPLIST) { StopListScreen(back) }
            composable(Routes.NOTIFICATIONS) { NotificationsScreen(back) }
            composable(Routes.SUPPORT) { SupportScreen(back) }
        }
    }
}
