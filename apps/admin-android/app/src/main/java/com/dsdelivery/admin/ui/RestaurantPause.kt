package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.data.AdminRestaurantDto
import com.dsdelivery.admin.data.RestaurantPauseRequest
import com.dsdelivery.admin.data.RestaurantPauseResponse
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

// "Vaqtinça yopiş" (owner request 2026-12-31, e.g. closed for New Year). The server decides the exact opening time; these are the words.
private val TASHKENT: ZoneId = ZoneId.of("Asia/Tashkent")
private val PAUSE_CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
val PAUSE_REASONS = listOf("HOLIDAY" to "Bayram", "REPAIR" to "Ta’mir", "OTHER" to "Boşqa sabab")

/** The days a closed restaurant can open on: from tomorrow, ten days ahead. In the night after midnight the coming morning is still offered. */
fun openDayChoices(now: LocalDateTime = LocalDateTime.now(TASHKENT)): List<LocalDate> {
    val first = if (now.hour < 4) now.toLocalDate() else now.toLocalDate().plusDays(1)
    return List(10) { first.plusDays(it.toLong()) }
}

fun openDayText(day: LocalDate, today: LocalDate = LocalDate.now(TASHKENT)): String = when (day) {
    today -> "Bugun, ${dayName(day)}"
    today.plusDays(1) -> "Ertaga, ${dayName(day)}"
    else -> dayName(day)
}

/** The chip of a closed restaurant: "Bayram: 3-yanvar 10:00 gaça yopiq", "Vaqtinça yopiq". */
fun pauseText(reason: String?, untilIso: String?): String {
    val until = untilIso?.let { runCatching { Instant.parse(it).atZone(TASHKENT) }.getOrNull() }
    val label = PAUSE_REASONS.firstOrNull { it.first == reason && reason != "OTHER" }?.second
    val state = if (until == null) "yopiq" else "${dayName(until.toLocalDate())} ${PAUSE_CLOCK.format(until)} gaça yopiq"
    return if (label != null) "$label: $state" else "Vaqtinça $state"
}

/** What customers read next to a closed restaurant (the same words as the customer app). */
fun pauseCustomerText(reason: String): String = when (reason) {
    "HOLIDAY" -> "Bayramda yopiq"
    "REPAIR" -> "Ta’mir uçun yopiq"
    else -> "Vaqtinça yopiq"
}

/** The message after closing; not yet accepted orders cannot be accepted any more, so they are named. */
fun pauseDoneText(name: String, reason: String, r: RestaurantPauseResponse): String =
    "$name yopildi. ${pauseText(reason, r.pausedUntil)}." +
        if (r.waitingOrders > 0) " ${r.waitingOrders} ta buyurtma hali qabul qilinmagan edi: mijozga qönğiroq qiling." else ""

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun RestaurantPauseSheet(r: AdminRestaurantDto, busy: Boolean, error: String?, onDismiss: () -> Unit, onSave: (RestaurantPauseRequest) -> Unit) {
    val days = remember { openDayChoices() }
    var reason by remember { mutableStateOf(r.pauseReason ?: "HOLIDAY") }
    var day by remember { mutableStateOf<LocalDate?>(null) }
    var byHand by remember { mutableStateOf(false) }
    ActionSheet(
        title = "${r.name}: vaqtinça yopiş",
        subtitle = "Mijozlar buyurtma bera olmaydi. Qabul qilingan buyurtmalar davom etadi, restoran ilovadan çiqib ketmaydi.",
        confirmText = "Ha, yopaman", enabled = day != null || byHand, busy = busy, error = error, onDismiss = onDismiss,
        onConfirm = { onSave(RestaurantPauseRequest(paused = true, reason = reason, openDay = day?.toString())) },
    ) {
        Text("Sababi", style = MaterialTheme.typography.titleSmall)
        PAUSE_REASONS.forEach { (code, label) -> PickOption(label, reason == code, { reason = code }, enabled = !busy) }
        Text("Qaysi kuni oçiladi", style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            days.forEach { d -> FilterChip(selected = day == d, enabled = !busy, onClick = { day = d; byHand = false }, label = { Text(openDayText(d)) }) }
        }
        PickOption("Özim oçmagunça yopiq", byHand, { byHand = true; day = null }, enabled = !busy)
        val opens = day
        Notice(
            "Mijoz köradi: «${pauseCustomerText(reason)}»." + when {
                opens != null -> " ${openDayText(opens)} kuni iş vaqti boşlanganda özi oçiladi."
                byHand -> " Özi oçilmaydi: siz yoki restoran oçasiz."
                else -> ""
            },
            Tone.WARN,
        )
    }
}
