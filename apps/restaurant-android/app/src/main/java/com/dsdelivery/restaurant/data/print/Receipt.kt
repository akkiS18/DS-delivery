package com.dsdelivery.restaurant.data.print

import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.OrderStatus
import com.dsdelivery.restaurant.data.model.Reservation
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** One line of a receipt. Drawn as a picture (see ReceiptPainter), so every letter prints on every printer. */
data class ReceiptLine(
    val text: String,
    /** Standing at the right edge of the same line (an amount). */
    val right: String? = null,
    val size: Size = Size.NORMAL,
    val bold: Boolean = false,
    val center: Boolean = false,
    /** In a frame, over the whole width: how the order is paid. */
    val boxed: Boolean = false,
    /** A dashed line; the text is not used. */
    val rule: Boolean = false
) {
    enum class Size { NORMAL, DISH, CODE }
}

private val RULE = ReceiptLine("", rule = true)

private fun money(v: Int): String = v.toString().reversed().chunked(3).joinToString(" ").reversed()

/** Printed again only when the dishes or the sum really changed (a dish ran out and the customer changed the order). */
fun Order.receiptSignature(): String = (items.joinToString("|") { "${it.quantity}x${it.name}" } + "|" + totalSom).hashCode().toString()

/** The customer's phone and address are never on paper: receipts end up in bins and on other people's bags. */
fun orderReceipt(o: Order, restaurantName: String, nowMillis: Long, updated: Boolean): List<ReceiptLine> = buildList {
    add(ReceiptLine(restaurantName.uppercase(), center = true, bold = true))
    add(ReceiptLine("DS Delivery", center = true))
    add(RULE)
    if (updated) add(ReceiptLine("BUYURTMA YANGILANDI", center = true, boxed = true, bold = true))
    if (o.isTest) add(ReceiptLine("SINOV BUYURTMASI", center = true, bold = true))
    add(ReceiptLine("#${o.code}", center = true, bold = true, size = ReceiptLine.Size.CODE))
    add(ReceiptLine(stamp(o.createdAtMillis ?: nowMillis), center = true))
    add(RULE)
    o.items.forEach { add(ReceiptLine(if (it.grams == null) "${it.quantity} x ${it.name.uppercase()}" else "${it.amount} ${it.title.uppercase()}", bold = true, size = ReceiptLine.Size.DISH)) }
    add(RULE)
    add(ReceiptLine("Taomlar", money(o.items.sumOf { it.subtotalSom })))
    if (o.serviceFeeSom > 0) add(ReceiptLine("Xizmat", money(o.serviceFeeSom)))
    add(ReceiptLine("JAMI", "${money(o.totalSom)} so‘m", bold = true))
    add(ReceiptLine(if (o.paymentMethod == "CASH") "NAQD: ${money(o.cashDueSom ?: o.totalSom)} so‘m oling" else "TO‘LANGAN", center = true, boxed = true, bold = true))
    add(ReceiptLine("Oladi: ${takenBy(o)}", center = true))
}

internal fun takenBy(o: Order): String = when {
    o.pickup -> "MIJOZ O‘ZI"
    o.selfDelivery -> "RESTORAN O‘ZI"
    o.isCourier -> "DS KURYER"
    o.walkOk -> "TAKSI YOKI RESTORAN O‘ZI"
    else -> "TAKSI"
}

fun reservationReceipt(r: Reservation, restaurantName: String): List<ReceiptLine> = buildList {
    add(ReceiptLine(restaurantName.uppercase(), center = true, bold = true))
    add(ReceiptLine("DS Delivery", center = true))
    add(RULE)
    add(ReceiptLine("STOL BRONI", center = true, bold = true))
    if (r.isTest) add(ReceiptLine("SINOV", center = true, bold = true))
    add(ReceiptLine(r.whenText, center = true, bold = true, size = ReceiptLine.Size.CODE))
    add(RULE)
    add(ReceiptLine("Bron", "#${r.code}"))
    add(ReceiptLine("Kishi soni", r.partySize.toString(), bold = true))
    add(ReceiptLine("Mijoz", r.customerName))
    add(ReceiptLine("Zaklad", "${money(r.depositSom)} so‘m"))
    r.note?.takeIf { it.isNotBlank() }?.let { add(ReceiptLine(it)) }
}

fun testReceipt(restaurantName: String, nowMillis: Long): List<ReceiptLine> = listOf(
    ReceiptLine(restaurantName.uppercase(), center = true, bold = true),
    ReceiptLine("DS Delivery", center = true), RULE,
    ReceiptLine("SINOV", center = true, bold = true, size = ReceiptLine.Size.CODE),
    ReceiptLine(stamp(nowMillis), center = true), RULE,
    ReceiptLine("O‘ o‘ G‘ g‘ Sh Ch", center = true),
    ReceiptLine("Printer ishlayapti", center = true, boxed = true, bold = true)
)

private fun stamp(millis: Long): String = SimpleDateFormat("dd.MM.yyyy HH:mm", Locale.US).format(Date(millis))

/** Pure. Words onto as many lines as needed; a word wider than the paper is cut. Never loses a letter of a dish name. */
internal fun wrap(text: String, room: Float, measure: (String) -> Float): List<String> {
    val out = mutableListOf<String>()
    var line = ""
    for (word in text.trim().split(Regex("\\s+"))) {
        var w = word
        if (line.isNotEmpty() && measure("$line $w") <= room) { line = "$line $w"; continue }
        if (line.isNotEmpty()) out += line
        while (w.length > 1 && measure(w) > room) {
            var n = w.length - 1
            while (n > 1 && measure(w.take(n)) > room) n--
            out += w.take(n)
            w = w.drop(n)
        }
        line = w
    }
    out += line
    return out
}

/** Older than this the kitchen has long been cooking it: a late receipt only confuses. */
internal const val FRESH_MS = 90 * 60_000L

/** Accepted (the time is chosen, nothing is asked from the customer), after printing was switched on, fresh, and not on paper as it is now. */
internal fun shouldPrint(o: Order, onPaper: String?, sinceMillis: Long, nowMillis: Long): Boolean {
    if (o.status != OrderStatus.PREPARING || o.needsPrepChoice || o.waitsForCustomer) return false
    val at = o.prep?.startedAtMillis ?: o.createdAtMillis ?: return false
    if (at < sinceMillis || nowMillis - at > FRESH_MS) return false
    return onPaper != o.receiptSignature()
}
