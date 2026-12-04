package com.dsdelivery.courier.ui

import androidx.compose.ui.graphics.Color
import com.dsdelivery.courier.data.DeliveryAction
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val clock = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())

fun clockOf(iso: String?): String? = iso?.let { runCatching { clock.format(Instant.parse(it)) }.getOrNull() }

fun mmss(totalSeconds: Long): String {
    val s = totalSeconds.coerceAtLeast(0)
    return "%d:%02d".format(s / 60, s % 60)
}

fun som(amount: Int): String = NumberFormat.getIntegerInstance(Locale("uz")).format(amount).replace(',', ' ') + " söm"

fun dialable(phone: String): String = phone.filter { it.isDigit() || it == '+' }

fun transportLabel(code: String): String = when (code) {
    "FOOT" -> "Piyoda"
    "BIKE" -> "Velosiped"
    "MOTO" -> "Moto"
    "CAR" -> "Maşina"
    else -> code
}

enum class Tone { URGENT, WARN, OK, NEUTRAL }

data class StatusLook(val label: String, val tone: Tone)

fun statusLook(status: String): StatusLook = when (status) {
    "ASSIGNED" -> StatusLook("Restoranga boring", Tone.WARN)
    "PICKED_UP" -> StatusLook("Mijozga olib borilmoqda", Tone.OK)
    "DELIVERED" -> StatusLook("Yetkazildi", Tone.OK)
    "NO_SHOW" -> StatusLook("Mijoz olmadi", Tone.URGENT)
    "CANCELLED" -> StatusLook("Bekor qilingan", Tone.NEUTRAL)
    "FALLBACK_TAXI" -> StatusLook("Taksiga ötkazilgan", Tone.NEUTRAL)
    else -> StatusLook(status, Tone.NEUTRAL)
}

fun actionLabel(action: String): String = when (action) {
    DeliveryAction.PICKED_UP -> "Taomni oldim"
    DeliveryAction.ARRIVED -> "Manzilga yetdim"
    DeliveryAction.DELIVERED -> "Yetkazildi (GPS)"
    DeliveryAction.NO_SHOW -> "Mijoz olmadi (GPS)"
    else -> action
}

fun toneColor(t: Tone): Color = when (t) {
    Tone.URGENT -> UrgentColor
    Tone.WARN -> WarnColor
    Tone.OK -> OkColor
    Tone.NEUTRAL -> NeutralColor
}
