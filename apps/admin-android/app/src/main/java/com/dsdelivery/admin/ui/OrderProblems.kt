package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.AttentionItem
import com.dsdelivery.admin.data.Severity
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.data.TodayOrderStep

// Pure logic of the order cards (no Compose), so it can be tested on the JVM.

/** Problems that are about ONE running order: they are shown inside that order's card, never as a card of their own (owner decision 2026-12-12). */
private val ORDER_KINDS = setOf(
    "CASH_UNACCEPTED", "PAYMENT_UNVERIFIED", "ORDER_UNSEEN", "TAXI_NEEDS_HELP", "READY_NO_TAXI", "PICKUP_WAITING", "NOT_DELIVERED",
)
const val KIND_OFFLINE = "RESTAURANT_OFFLINE"

/** The problems of each order (by code), and everything else that needs a row of its own. */
data class MergedAttention(val byOrder: Map<String, List<AttentionItem>>, val rest: List<AttentionItem>) {
    fun of(o: TodayOrderDto): List<AttentionItem> = byOrder[o.code].orEmpty()
}

/**
 * Puts the attention items onto the running orders. A dark restaurant app has no order code, so it goes to every order that still waits for that
 * restaurant. An item whose order is not among [active] is never lost: it stays in [MergedAttention.rest].
 */
fun mergeAttention(active: List<TodayOrderDto>, items: List<AttentionItem>): MergedAttention {
    val byOrder = LinkedHashMap<String, MutableList<AttentionItem>>()
    val rest = ArrayList<AttentionItem>()
    val codes = active.map { it.code }.toSet()
    for (item in items) {
        val targets = when {
            item.kind in ORDER_KINDS -> listOfNotNull(item.orderCode?.takeIf { it in codes })
            item.kind == KIND_OFFLINE -> active.filter { it.restaurantId != null && it.restaurantId == item.restaurant?.id && it.accepted != true }.map { it.code }
            else -> emptyList()
        }
        if (targets.isEmpty()) rest.add(item) else targets.forEach { byOrder.getOrPut(it) { ArrayList() }.add(item) }
    }
    // The order's own problem comes before the restaurant's; the worse one first.
    val sorted = byOrder.mapValues { (_, l) -> l.sortedWith(compareBy({ it.kind == KIND_OFFLINE }, { severityRank(it.severity) })) }
    return MergedAttention(sorted, rest)
}

private fun severityRank(s: String): Int = when (s) {
    Severity.CRITICAL -> 0
    Severity.HIGH -> 1
    else -> 2
}

/** Orders with a problem first (an unacknowledged one before one that was quieted), then newest first as the server sent them. */
fun urgentFirst(active: List<TodayOrderDto>, merged: MergedAttention): List<TodayOrderDto> = active.sortedBy { o ->
    val p = merged.of(o)
    when {
        p.isEmpty() -> 2
        p.all { it.acked } -> 1
        else -> 0
    }
}

/** "#K7M2P · Joxa taxi · DECLINED · 9 daqiqa" -> "Joxa taxi · rad etdi": the code, the sum and the minutes are already on the card. */
fun problemDetail(detail: String): String = detail.split(" · ")
    .filterNot { it.startsWith("#") || it.endsWith(" söm") || it.endsWith(" daqiqa") }
    .joinToString(" · ") {
        when (it) {
            "DECLINED" -> "rad etdi"
            "CANCELLATION_PENDING" -> "bekor qilinmoqda"
            "NEEDS_HELP" -> "yordam kerak"
            else -> it
        }
    }

/** "6:24" under an hour, "2 soat 10 daq" after that. */
fun waitClock(seconds: Long): String {
    val s = seconds.coerceAtLeast(0)
    return if (s < 3600) "${s / 60}:${(s % 60).toString().padStart(2, '0')}" else "${s / 3600} soat ${(s % 3600) / 60} daq"
}

/** Steps of a refund (`refundDots`). An order is drawn as a road instead: OrderRoadModel.kt. */
enum class DotState { DONE, CURRENT, FUTURE, URGENT, CANCELLED, DELIVERED }
data class Dot(val label: String, val note: String, val state: DotState)

/** "2× Lavaş, 1× Kola". */
fun dishesLine(o: TodayOrderDto): String = o.items.orEmpty().joinToString(", ") { "${it.quantity}× ${it.name}" }

/** Second line of a finished order's row: when, and who handed it over or why it was closed. */
fun finishedLine(o: TodayOrderDto): String {
    val d = o.delivery
    if (o.stage == "CANCELLED") {
        val at = stampOf(o.track?.lastOrNull()?.at ?: o.steps?.lastOrNull()?.at ?: o.createdAt)
        return "$at · ${o.closeReason ?: "Bekor qilindi"}"
    }
    val who = when {
        d.confirmedBy == "TAXI" -> d.taxiCompany ?: "Taksi"
        d.confirmedBy == "COURIER" -> "DS Kuryer"
        d.confirmedBy == "RESTAURANT" && d.mode == "PICKUP" -> "olib ketdi"
        d.confirmedBy == "RESTAURANT" -> "restoran özi"
        else -> deliveryModeLabel(d.mode)
    }
    return "${stampOf(d.deliveredAt ?: o.createdAt)} · $who"
}

/** Every recorded event of an order as "14:05 text" pairs for the "Batafsil" part. */
fun eventLines(steps: List<TodayOrderStep>?): List<Pair<String, String>> = steps.orEmpty().map { (clockOf(it.at) ?: "") to it.text }
