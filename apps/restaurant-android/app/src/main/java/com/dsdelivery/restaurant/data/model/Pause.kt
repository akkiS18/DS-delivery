package com.dsdelivery.restaurant.data.model

/** How long the restaurant stops taking orders (owner decision 2026-12-22). */
enum class PauseChoice(val label: String) {
    HALF_HOUR("30 daqiqa"), HOUR("1 soat"), NEXT_DAY("Ertagacha"), ENDLESS("Men yoqmaguncha")
}

/**
 * A pause that ends by itself. [endsAt] is on the phone's monotonic clock (counted from the seconds the server sent), so a wrong phone clock does
 * not matter; [timeText] is the server's ready "15:38".
 */
data class TimedPause(val timeText: String, val today: Boolean, val endsAt: Long, val totalMs: Long) {
    fun leftMs(now: Long): Long = (endsAt - now).coerceAtLeast(0)
    /** The part of the pause still ahead, 0..1. */
    fun leftFraction(now: Long): Float = if (totalMs <= 0) 0f else (leftMs(now).toFloat() / totalMs).coerceIn(0f, 1f)
    val untilText: String get() = when { today -> timeText; totalMs < 36 * 3_600_000L -> "Ertaga $timeText"; else -> "Keyingi ish kuni $timeText" }
}

/** "47 daqiqa", "1 soat 20 daqiqa"; the last minute still says "1 daqiqa". */
fun pauseLeftText(leftMs: Long): String {
    val minutes = ((leftMs + 59_999) / 60_000).coerceAtLeast(1)
    val h = minutes / 60
    val m = minutes % 60
    return listOfNotNull(if (h > 0) "$h soat" else null, if (m > 0) "$m daqiqa" else null).joinToString(" ")
}
