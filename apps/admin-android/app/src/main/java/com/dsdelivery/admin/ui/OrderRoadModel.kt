package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.TodayOrderDto
import java.time.Instant

// Pure logic of the road on the order card (owner's choice 2026-12-21, mockup 20c): how far the order is and what is written under the arc. No Compose.

enum class RoadMark { BELL, CARD, POT, BAG, SCOOTER, TAXI, WALK, CHECK, CLOSED }
enum class RoadLook { RUNNING, URGENT, DELIVERED, CLOSED }

/** [at] = place on the arc, 0 = restaurant, 1 = customer. [figure] is empty when the time is not known: a guess is never shown. */
data class RoadState(
    val at: Float, val mark: RoadMark, val look: RoadLook,
    val figure: String, val unit: String, val title: String,
    /** When the order came in, and one fact that helps now. */
    val start: String, val note: String,
)

/** Not real distances: every step has its own place, always the same one, clear of both ends of the arc. */
private fun placeOf(key: String?): Float = when (key) {
    "ACCEPTED" -> 0.33f
    "READY" -> 0.52f
    "ON_WAY" -> 0.70f
    else -> 0.17f // PLACED, PAID
}

private fun instant(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

private fun secondsBetween(from: String?, to: Instant?): Long? {
    val a = instant(from) ?: return null
    return to?.let { (it.epochSecond - a.epochSecond).takeIf { s -> s >= 0 } }
}

/** A dish of the order ran out and the customer did not answer in time. */
internal const val KIND_SHORTAGE = "SHORTAGE_NO_ANSWER"

/** The line under the dishes when one of them ran out; null when nothing ran out. */
internal fun shortageText(o: TodayOrderDto): Pair<String, Tone>? {
    val s = o.shortage ?: return null
    val gone = "Tugagan: " + s.missing.orEmpty().joinToString(", ") { it.name } + "."
    return when (s.state) {
        "ASKED" -> "$gone Mijoz javobi kutilmoqda${clockOf(s.answerBy)?.let { ", muddati $it" }.orEmpty()}" to Tone.WARN
        "PAYING" -> "$gone Mijoz boşqa taom tanladi, farqi ${somText(s.extraSom.takeIf { it > 0 } ?: ((s.newTotalSom ?: o.totalSom) - o.totalSom))}ni tölayapti" to Tone.WARN
        "KEPT" -> {
            val plus = s.added.orEmpty().takeIf { it.isNotEmpty() }?.joinToString(", ", " Qöşildi: ", ".") { "${it.quantity}× ${it.name}" }.orEmpty()
            val money = when {
                s.refundSom > 0 -> " Mijozga ${somText(s.refundSom)} qaytariladi"
                s.extraSom > 0 -> " Mijoz ${somText(s.extraSom)} qöşib töladi"
                else -> " Buyurtma yangilandi"
            }
            gone + plus + money to Tone.OK
        }
        "CANCELLED" -> "$gone Mijoz buyurtmani bekor qildi" to Tone.NEUTRAL
        else -> null
    }
}

/** 8 -> "8" "daq", 130 minutes -> "2:10" "soat", two days -> "2" "kun". */
internal fun roadFigure(seconds: Long?): Pair<String, String> {
    val m = (seconds ?: return "" to "") / 60
    return when {
        m < 60 -> "$m" to "daq"
        m < 24 * 60 -> "${m / 60}:${(m % 60).toString().padStart(2, '0')}" to "soat"
        else -> "${m / (24 * 60)}" to "kun"
    }
}

/**
 * [urgentKind] = the order's own open problem and [urgentAgeSec] its age, the same number as in the red band above. The server decides how far the order
 * is; the road only draws it. Null for an order without steps (an older server).
 */
fun roadOf(o: TodayOrderDto, urgentKind: String?, urgentAgeSec: Long?, now: Instant): RoadState? {
    val track = o.track?.takeIf { it.isNotEmpty() } ?: return null
    fun at(key: String) = track.firstOrNull { it.key == key }?.at
    val start = stampOf(o.createdAt)
    val mode = o.delivery.mode

    if (o.stage == "DELIVERED") {
        val end = instant(at("DONE") ?: o.delivery.deliveredAt)
        val (n, u) = roadFigure(secondsBetween(o.createdAt, end))
        val cook = secondsBetween(at("ACCEPTED"), instant(at("READY")))
        val way = secondsBetween(at("ON_WAY"), instant(at("DONE")))
        val parts = listOfNotNull(cook?.let { "tayyorlaş ${short(it)}" }, way?.let { "yölda ${short(it)}" }).joinToString(", ")
        return RoadState(1f, RoadMark.CHECK, RoadLook.DELIVERED, n, u, track.last().label, start, parts.replaceFirstChar { it.uppercase() })
    }
    if (o.stage == "CANCELLED") {
        val last = track.last()
        val (n, u) = roadFigure(secondsBetween(o.createdAt, instant(last.at)))
        val title = when (last.label) { "Rad etildi" -> "Restoran rad etdi"; "Bekor" -> "Bekor qilindi"; else -> last.label }
        return RoadState(placeOf(track.lastOrNull { it.state == "DONE" }?.key), RoadMark.CLOSED, RoadLook.CLOSED, n, u, title, start, o.closeReason.orEmpty())
    }

    val i = track.indexOfFirst { it.state == "CURRENT" }.coerceAtLeast(0)
    val step = track[i]
    val place = placeOf(step.key)
    if (urgentKind != null && urgentKind != KIND_OFFLINE) {
        val (mark, title, note) = when (urgentKind) {
            "TAXI_NEEDS_HELP" -> Triple(RoadMark.TAXI, "Taksi muammoli", "Taksini tekşiriş kerak")
            "READY_NO_TAXI" -> Triple(RoadMark.TAXI, "Taksi kutilmoqda", "Taksini tekşiriş kerak")
            "PICKUP_WAITING" -> Triple(RoadMark.BAG, "Mijoz olib ketmadi", "Mijozga qönğiroq qiliş vaqti keldi")
            "NOT_DELIVERED" -> Triple(RoadMark.TAXI, "Yetkazildimi?", "Yetkazilgani hali tasdiqlanmagan")
            KIND_SHORTAGE -> Triple(RoadMark.BELL, "Mijoz javob bermadi", "Taom tugagan, mijozga qönğiroq qiling")
            else -> Triple(RoadMark.BELL, "Javob kutilmoqda", "Restoranga qönğiroq qiliş vaqti keldi")
        }
        val s = urgentAgeSec?.coerceAtLeast(0)
        val (n, u) = if (s != null && s < 3600) waitClock(s) to "" else roadFigure(s)
        return RoadState(place, mark, RoadLook.URGENT, n, u, title, start, note)
    }

    val (n, u) = roadFigure(secondsBetween(step.at, now))
    fun running(mark: RoadMark, title: String, note: String) = RoadState(place, mark, RoadLook.RUNNING, n, u, title, start, note)
    val cooked = secondsBetween(at("ACCEPTED"), instant(at("READY")))?.let { "Tayyorlaş ${short(it)}" }.orEmpty()
    return when (step.key) {
        "ACCEPTED" -> {
            // A card order also waits for the money, so its minutes say nothing about the restaurant.
            val quick = secondsBetween(o.createdAt, instant(step.at)).takeIf { o.paymentMethod == "CASH" }?.div(60)
            running(RoadMark.POT, "Tayyorlanmoqda", when {
                quick == null -> clockOf(step.at)?.let { "Qabul qilindi: $it" }.orEmpty()
                quick == 0L -> "Restoran darrov qabul qildi"
                else -> "Restoran $quick daqiqada qabul qildi"
            })
        }
        "READY" -> when (mode) {
            "PICKUP" -> running(RoadMark.BAG, "Mijoz kutilmoqda", cooked)
            "SELF" -> running(RoadMark.WALK, "Restoran yetkazadi", cooked)
            "COURIER" -> running(RoadMark.BAG, "Kuryer kutilmoqda", cooked)
            else -> running(RoadMark.BAG, "Taksi kutilmoqda", cooked)
        }
        "ON_WAY" -> running(
            if (mode == "COURIER") RoadMark.SCOOTER else RoadMark.TAXI, if (mode == "COURIER") "Kuryer yölda" else "Taksi yölda",
            secondsBetween(o.createdAt, now)?.let { "Buyurtma tuşganiga ${ageText(it)} böldi" }.orEmpty(),
        )
        else ->
            if (track.getOrNull(i + 1)?.key == "PAID") running(RoadMark.CARD, "Tölov kutilmoqda", "Pul hali tasdiqlanmagan")
            else running(RoadMark.BELL, "Javob kutilmoqda", "Restoran hali qabul qilmadi")
    }
}

private fun short(seconds: Long): String = roadFigure(seconds).let { (n, u) -> "$n $u" }

data class ArcPoint(val x: Float, val y: Float)

/** The arc in dp for a card [width] wide: a quadratic curve that always starts and ends at the centres of the two round ends. */
class RoadArc(width: Float) {
    val start = ArcPoint(18f, 76f)
    val end = ArcPoint((width - 18f).coerceAtLeast(18f), 76f)
    private val pull = ArcPoint((start.x + end.x) / 2, -34f)

    private fun mix(a: ArcPoint, b: ArcPoint, t: Float) = ArcPoint(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)

    /** The piece from the start to [t]: its own control point and its end, which lies on the full arc. */
    fun cut(t: Float): Pair<ArcPoint, ArcPoint> = mix(start, pull, t).let { c -> c to mix(c, mix(pull, end, t), t) }
    fun at(t: Float): ArcPoint = cut(t).second
}
