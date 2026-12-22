package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.TodayOrderDto

// Words of an order (channel, payment, delivery). The card itself is in OrderCard.kt.

fun channelLabel(channel: String): String = when (channel) {
    "TELEGRAM" -> "Telegram (Mini App)"
    "APP" -> "Ilova (Android)"
    "APP_OR_TELEGRAM" -> "Ilova yoki Telegram (hisob ulangan)"
    else -> channel
}

fun payLabel(method: String?): String = when (method) {
    "CASH" -> "naqd"
    "CARD" -> "karta"
    "CARD_MANUAL" -> "karta (restoran tekşiradi)"
    else -> "tölov yöq"
}

fun deliveryModeLabel(mode: String): String = when (mode) {
    "TAXI" -> "Taksi"
    "SELF" -> "Restoran özi yetkazadi"
    "PICKUP" -> "Mijoz özi olib ketadi"
    "COURIER" -> "DS Kuryer"
    else -> mode
}

/** One line under the order: who delivered it, or where it is now. */
fun deliverySummary(o: TodayOrderDto): String {
    val d = o.delivery
    val time = clockOf(d.deliveredAt)?.let { " $it" } ?: ""
    return when {
        d.confirmedBy == "TAXI" -> "${d.taxiCompany ?: "Taksi"} yetkazdi$time"
        d.confirmedBy == "COURIER" -> "DS Kuryer${d.courierName?.let { ": $it" } ?: ""} yetkazdi$time"
        d.confirmedBy == "RESTAURANT" && d.mode == "PICKUP" -> "Mijoz olib ketdi$time"
        d.confirmedBy == "RESTAURANT" -> "Restoran özi yetkazdi$time"
        o.stage == "CANCELLED" -> deliveryModeLabel(d.mode)
        d.mode == "COURIER" && d.courierName != null -> "DS Kuryer: ${d.courierName}"
        d.mode == "TAXI" && d.taxiCompany != null -> "Taksi: ${d.taxiCompany}"
        else -> deliveryModeLabel(d.mode)
    }
}
