package com.dsdelivery.courier.ui

import androidx.compose.ui.graphics.Color
import com.dsdelivery.courier.data.DeliveryAction
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val clock = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())

fun clockOf(iso: String?): String? = iso?.let { runCatching { clock.format(Instant.parse(it)) }.getOrNull() }

fun mmss(totalSeconds: Long): String {
    val s = totalSeconds.coerceAtLeast(0)
    return "%d:%02d".format(Locale.US, s / 60, s % 60)
}

fun som(amount: Int, suffix: String = "so‘m"): String {
    val neg = amount < 0
    val absVal = kotlin.math.abs(amount)
    val formatted = String.format(Locale.US, "%,d", absVal).replace(',', ' ')
    return (if (neg) "−" else "") + formatted + " " + suffix
}

fun dialable(phone: String): String = phone.filter { it.isDigit() || it == '+' }

fun transportLabel(code: String, s: CourierStrings = stringsFor(AppLang.UZ_OLD)): String = when (code) {
    "FOOT" -> s.trFoot
    "BIKE" -> s.trBike
    "MOTO" -> s.trMoto
    "CAR" -> s.trCar
    else -> code
}

enum class Tone { URGENT, WARN, OK, NEUTRAL }

data class StatusLook(val label: String, val tone: Tone)

fun statusLook(status: String, s: CourierStrings = stringsFor(AppLang.UZ_OLD)): StatusLook = when (status) {
    "ASSIGNED" -> StatusLook(s.statusAssigned, Tone.WARN)
    "PICKED_UP" -> StatusLook(s.statusPickedUp, Tone.OK)
    "DELIVERED" -> StatusLook(s.statusDelivered, Tone.OK)
    "NO_SHOW" -> StatusLook(s.statusNoShow, Tone.URGENT)
    "CANCELLED" -> StatusLook(s.statusCancelled, Tone.NEUTRAL)
    "FALLBACK_TAXI" -> StatusLook(s.statusFallbackTaxi, Tone.NEUTRAL)
    else -> StatusLook(status, Tone.NEUTRAL)
}

fun actionLabel(action: String, s: CourierStrings = stringsFor(AppLang.UZ_OLD)): String = when (action) {
    DeliveryAction.PICKED_UP -> s.actPickedUp
    DeliveryAction.ARRIVED -> s.actArrived
    DeliveryAction.DELIVERED -> s.actDelivered
    DeliveryAction.NO_SHOW -> s.actNoShow
    else -> action
}

fun toneColor(t: Tone): Color = when (t) {
    Tone.URGENT -> UrgentColor
    Tone.WARN -> WarnColor
    Tone.OK -> OkColor
    Tone.NEUTRAL -> NeutralColor
}

fun routeDistance(meters: Int, s: CourierStrings): String {
    if (meters < 1000) {
        val rounded = maxOf(50, ((meters + 25) / 50) * 50)
        return s.distMetersShort(rounded)
    }
    val km = String.format(Locale.US, "%.1f", meters / 1000.0)
    return s.distKmShort(km)
}

fun routeSummary(stats: RouteStats, s: CourierStrings): String =
    "${s.etaMinShort(stats.etaMin)} • ${routeDistance(stats.distanceM, s)}"
