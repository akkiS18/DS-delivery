package com.dsdelivery.courier.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.R

val DsEmerald = Color(0xFF087F5B)
val DsEmeraldDark = Color(0xFF064E3B)
val DsMint = Color(0xFF42D697)
val DsGold = Color(0xFFFFC72C)
val DsCanvas = Color(0xFFF5FBF7)
val DsInk = Color(0xFF1B3031)
val DsMuted = Color(0xFF526B6C)
val DsOutline = Color(0xFFD5E6DE)
val DsCardMint = Color(0xFFE7F6EE)

val CourierGreen = DsEmerald
val CourierAccent = Color(0xFF0CA678)

val UrgentColor = Color(0xFFDC2626)
val WarnColor = Color(0xFFD97706)
val OkColor = DsEmerald
val NeutralColor = DsMuted

private val LightColors = lightColorScheme(
    primary = DsEmerald,
    onPrimary = Color.White,
    primaryContainer = DsCardMint,
    onPrimaryContainer = DsEmeraldDark,
    secondary = CourierAccent,
    onSecondary = Color.White,
    tertiary = DsGold,
    onTertiary = DsInk,
    background = DsCanvas,
    onBackground = DsInk,
    surface = Color.White,
    onSurface = DsInk,
    surfaceVariant = Color(0xFFEBF5EF),
    onSurfaceVariant = DsMuted,
    outline = DsOutline,
    error = UrgentColor,
    onError = Color.White,
)

private val DarkColors = darkColorScheme(
    primary = DsMint,
    onPrimary = Color(0xFF04261B),
    primaryContainer = Color(0xFF0B3B2C),
    onPrimaryContainer = Color(0xFFD3F9E8),
    secondary = DsMint,
    onSecondary = Color(0xFF04261B),
    tertiary = DsGold,
    onTertiary = DsInk,
    background = Color(0xFF0E1A19),
    onBackground = Color(0xFFEBF7F2),
    surface = Color(0xFF152524),
    onSurface = Color(0xFFEBF7F2),
    surfaceVariant = Color(0xFF1B302E),
    onSurfaceVariant = Color(0xFF9AB8B2),
    outline = Color(0xFF233B39),
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
)

private val DsFontFamily = FontFamily(Font(R.font.manrope))

private val DsTypography = Typography(
    titleLarge = TextStyle(fontFamily = DsFontFamily, fontSize = 23.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
    titleMedium = TextStyle(fontFamily = DsFontFamily, fontSize = 18.sp, fontWeight = FontWeight.SemiBold),
    titleSmall = TextStyle(fontFamily = DsFontFamily, fontSize = 15.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontFamily = DsFontFamily, fontSize = 16.sp, fontWeight = FontWeight.Normal),
    bodyMedium = TextStyle(fontFamily = DsFontFamily, fontSize = 14.sp, fontWeight = FontWeight.Normal),
    labelLarge = TextStyle(fontFamily = DsFontFamily, fontSize = 15.sp, fontWeight = FontWeight.SemiBold),
    labelMedium = TextStyle(fontFamily = DsFontFamily, fontSize = 12.sp, fontWeight = FontWeight.Medium),
)

@Composable
fun DSCourierTheme(
    lang: AppLang = AppLang.UZ_OLD,
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkColors else LightColors
    CompositionLocalProvider(LocalStrings provides stringsFor(lang)) {
        MaterialTheme(colorScheme = colors, typography = DsTypography, content = content)
    }
}
