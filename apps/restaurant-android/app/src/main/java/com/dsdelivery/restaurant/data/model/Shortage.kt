package com.dsdelivery.restaurant.data.model

import java.text.NumberFormat
import java.util.Locale

/** "Bitta taom tugagan": the kitchen named a dish that ran out, the customer changes the order or cancels it. */
enum class ShortageState {
    /** Waiting for the customer. */
    ASKED,
    /** The customer took dearer dishes and is paying the difference. */
    PAYING,
    KEPT, CANCELLED;

    companion object {
        fun fromRaw(raw: String?): ShortageState? = entries.firstOrNull { it.name == raw }
    }
}

data class ShortItem(val itemId: String?, val name: String, val quantity: Int)

data class Shortage(
    val state: ShortageState,
    val missing: List<ShortItem>,
    val added: List<ShortItem>,
    /** The server's time until which the answer is awaited; after it DS calls the customer. */
    val answerByMillis: Long?,
    val oldTotalSom: Int,
    val newTotalSom: Int?,
    val refundSom: Int,
    val extraSom: Int,
    /** Somebody in the kitchen confirmed the answer. */
    val seen: Boolean
) {
    val open: Boolean get() = state == ShortageState.ASKED || state == ShortageState.PAYING
    val missingNames: String get() = missing.joinToString(", ") { it.name }

    /** Whole minutes left (rounded up), 0 when the time is over. */
    fun minutesLeft(clock: ServerClock?, nowElapsed: Long): Long? {
        val by = answerByMillis ?: return null
        val now = clock?.now(nowElapsed) ?: return null
        return ((by - now + 59_999) / 60_000).coerceAtLeast(0)
    }
}

data class ShortageAnswer(val orderId: String, val orderCode: String, val shortage: Shortage) {
    val key: String get() = "$orderId:${shortage.state}:${shortage.missingNames}:${shortage.newTotalSom}"
}

fun som(v: Int): String = "${NumberFormat.getNumberInstance(Locale("uz", "UZ")).format(v)} so‘m"

fun Shortage.answerTitle(): String = if (state == ShortageState.CANCELLED) "Mijoz buyurtmani bekor qildi" else "Mijoz buyurtmani yangiladi"

/** What the kitchen has to do now, in one or two sentences. */
fun Shortage.answerText(): String = when (state) {
    ShortageState.CANCELLED -> "Tayyorlamang. Mijoz to‘lagan bo‘lsa, pulni unga DS qaytaradi."
    ShortageState.KEPT -> {
        val plus = if (added.isEmpty()) "Mijoz qolganini oladi." else "Qo‘shildi: ${added.joinToString(", ") { "${it.quantity} × ${it.name}" }}."
        val money = when {
            refundSom > 0 -> " ${som(refundSom)}ni unga DS qaytaradi."
            extraSom > 0 -> " ${som(extraSom)} qo‘shimcha to‘landi."
            else -> ""
        }
        plus + money
    }
    ShortageState.ASKED -> "Javob kutilmoqda."
    ShortageState.PAYING -> "Mijoz boshqa taom tanladi, farqini to‘layapti."
}
