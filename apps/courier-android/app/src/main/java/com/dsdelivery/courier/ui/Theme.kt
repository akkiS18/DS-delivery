package com.dsdelivery.courier.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

private val Ink = Color(0xFF1B1B1F)
val CourierGreen = Color(0xFF166534)
val CourierAccent = Color(0xFF15803D)

val UrgentColor = Color(0xFFD32F2F)
val WarnColor = Color(0xFFEF6C00)
val OkColor = Color(0xFF2E7D32)
val NeutralColor = Color(0xFF616161)

private val Colors = lightColorScheme(
    primary = CourierGreen,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDCFCE7),
    onPrimaryContainer = Color(0xFF052E16),
    secondary = Color(0xFF4A4A52),
    background = Color(0xFFF6F7F8),
    onBackground = Ink,
    surface = Color.White,
    onSurface = Ink,
    surfaceVariant = Color(0xFFEDEDF1),
    onSurfaceVariant = Color(0xFF55555C),
    error = UrgentColor,
)

private val Type = Typography(
    titleLarge = TextStyle(fontSize = 23.sp, fontWeight = FontWeight.Bold),
    titleMedium = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 16.sp),
    bodyMedium = TextStyle(fontSize = 14.sp),
    labelLarge = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
)

@Composable
fun DSCourierTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = Colors, typography = Type, content = content)
}
