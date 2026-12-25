package com.dsdelivery.restaurant.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

private val LightColorScheme = lightColorScheme(
    primary = BrandPrimary,
    onPrimary = Color.White,
    primaryContainer = BrandMintLight,
    onPrimaryContainer = BrandDark,
    secondary = BrandMint,
    onSecondary = BrandDark,
    secondaryContainer = BrandMintLight,
    onSecondaryContainer = BrandDark,
    background = BrandBackground,
    onBackground = Ink,
    surface = BrandSurface,
    onSurface = Ink,
    surfaceVariant = BrandSurfaceVariant,
    onSurfaceVariant = TextSecondary,
    surfaceTint = Color.White,
    error = ErrorRed,
    onError = Color.White
)

private val DarkColorScheme = darkColorScheme(
    primary = BrandMint,
    onPrimary = BrandDark,
    primaryContainer = BrandPrimaryDark,
    onPrimaryContainer = Color.White,
    secondary = BrandMint,
    onSecondary = BrandDark,
    background = Color(0xFF111D1E),
    onBackground = Color(0xFFE4F7EE),
    surface = BrandDark,
    onSurface = Color(0xFFE4F7EE),
    surfaceVariant = Color(0xFF264041),
    onSurfaceVariant = Color(0xFFA6BCBD),
    error = Color(0xFFEF4444),
    onError = Color.White
)

@Composable
fun DSRestaurantTheme(
    // Always light (audit A3, owner 2026-11-22 "Doim yorug‘"): in the phone's dark mode fixed colours made texts such as the cash amount invisible.
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window
            window?.let {
                it.statusBarColor = Color.White.toArgb()
                it.navigationBarColor = Color.White.toArgb()
                WindowCompat.getInsetsController(it, view).isAppearanceLightStatusBars = true
                WindowCompat.getInsetsController(it, view).isAppearanceLightNavigationBars = true
            }
        }
    }

    MaterialTheme(
        colorScheme = colorScheme,
        typography = Typography,
        content = content
    )
}
