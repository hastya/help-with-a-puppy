package ru.helpwithapet.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp

/** Тёплая палитра, совпадает с веб-кабинетом (web/src/components/Providers.tsx) */
val Brand = Color(0xFFE27D60)
val Sage = Color(0xFF41B3A3)
val Danger = Color(0xFFC62828)
val Warning = Color(0xFFEF8F00)
val Ok = Color(0xFF2E7D32)

private val Light = lightColorScheme(
    primary = Brand, onPrimary = Color.White, primaryContainer = Color(0xFFFFDBCF), onPrimaryContainer = Color(0xFF3A0B00),
    secondary = Sage, onSecondary = Color.White, secondaryContainer = Color(0xFFCDEFE9), onSecondaryContainer = Color(0xFF00201C),
    background = Color(0xFFFFF8F3), surface = Color(0xFFFFFBF8), surfaceVariant = Color(0xFFF5E6DE), onSurfaceVariant = Color(0xFF53433E),
    surfaceContainer = Color(0xFFFBEFE8), surfaceContainerHigh = Color(0xFFF6E8E0), error = Danger,
)
private val Dark = darkColorScheme(
    primary = Color(0xFFFFB59F), onPrimary = Color(0xFF5C1A06), primaryContainer = Color(0xFF7B2F18),
    secondary = Color(0xFF84D6CA), background = Color(0xFF1B1512), surface = Color(0xFF221A16), surfaceVariant = Color(0xFF53433E),
)

@Composable
fun HwpTheme(mode: String = "system", content: @Composable () -> Unit) {
    val dark = when (mode) { "dark" -> true; "light" -> false; else -> isSystemInDarkTheme() }
    MaterialTheme(
        colorScheme = if (dark) Dark else Light,
        shapes = Shapes(small = RoundedCornerShape(10.dp), medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(24.dp)),
        content = content,
    )
}
