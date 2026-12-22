package com.dsdelivery.admin.ui

/**
 * The raw colours of DS Admin (ARGB). Kept as plain numbers so the JVM contrast test can check them without Compose.
 * Rules (docs/ADMIN_UI_PLAN.md): graphite neutrals + ONE accent (indigo); red / amber / green are status colours only and always come with an icon and text.
 * Every text pair must reach WCAG AA (4.5:1); PaletteTest enforces it.
 */
internal class PaletteSet(
    val background: Long, val surface: Long, val surfaceVariant: Long, val outline: Long,
    val onSurface: Long, val onSurfaceVariant: Long,
    val primary: Long, val onPrimary: Long, val primaryContainer: Long, val onPrimaryContainer: Long,
    val urgent: Long, val urgentContainer: Long,
    val warn: Long, val warnContainer: Long,
    val ok: Long, val okContainer: Long,
    /** Chat bubbles: what we wrote and what the customer wrote. */
    val bubbleMine: Long, val bubbleTheirs: Long,
)

internal object Palette {
    val Light = PaletteSet(
        background = 0xFFF8F3F0, surface = 0xFFFFFFFF, surfaceVariant = 0xFFEDE6E1, outline = 0xFFD9CFC8,
        onSurface = 0xFF0C1B33, onSurfaceVariant = 0xFF535D6C,
        primary = 0xFF014BAA, onPrimary = 0xFFF8F3F0, primaryContainer = 0xFFE6EEF9, onPrimaryContainer = 0xFF002D6B,
        urgent = 0xFFC62828, urgentContainer = 0xFFFDECEC,
        warn = 0xFF9A5600, warnContainer = 0xFFFFF1DC,
        ok = 0xFF1E7B4A, okContainer = 0xFFE3F4EB,
        bubbleMine = 0xFFD9E8FC, bubbleTheirs = 0xFFFFFFFF,
    )
    val Dark = PaletteSet(
        background = 0xFF081529, surface = 0xFF0F223F, surfaceVariant = 0xFF17315A, outline = 0xFF284675,
        onSurface = 0xFFF8F3F0, onSurfaceVariant = 0xFFB8CAE4,
        primary = 0xFFA6CBFF, onPrimary = 0xFF002760, primaryContainer = 0xFF013E8E, onPrimaryContainer = 0xFFF8F3F0,
        urgent = 0xFFFF8A80, urgentContainer = 0xFF3F1D1D,
        warn = 0xFFFFB74D, warnContainer = 0xFF3D2C10,
        ok = 0xFF6FD29B, okContainer = 0xFF163626,
        bubbleMine = 0xFF1B4F96, bubbleTheirs = 0xFF17315A,
    )
}

/** WCAG 2.x relative luminance and contrast ratio of two ARGB colours (alpha ignored). */
internal object Contrast {
    private fun channel(v: Int): Double { val c = v / 255.0; return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4) }
    fun luminance(argb: Long): Double {
        val r = ((argb shr 16) and 0xFF).toInt(); val g = ((argb shr 8) and 0xFF).toInt(); val b = (argb and 0xFF).toInt()
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    fun ratio(a: Long, b: Long): Double {
        val la = luminance(a); val lb = luminance(b)
        return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
    }
}
