package com.dsdelivery.restaurant.unitchecks

import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.OrderAction
import com.dsdelivery.restaurant.data.model.OrderItem
import com.dsdelivery.restaurant.data.model.OrderStatus
import com.dsdelivery.restaurant.data.model.PrepInfo
import com.dsdelivery.restaurant.data.model.Shortage
import com.dsdelivery.restaurant.data.model.ShortageState
import com.dsdelivery.restaurant.data.print.EscPos
import com.dsdelivery.restaurant.data.print.orderReceipt
import com.dsdelivery.restaurant.data.print.receiptSignature
import com.dsdelivery.restaurant.data.print.shouldPrint
import com.dsdelivery.restaurant.data.print.wrap
import kotlin.system.exitProcess

private var failures = 0
private fun check(name: String, actual: Any?, expected: Any?) {
    if (actual == expected) println("  ok  $name") else { failures++; println("FAIL  $name: got $actual, expected $expected") }
}

fun main() {
    println("Receipts")
    val now = 1_800_000_000_000L
    fun prep(startedAgoMin: Long, chosen: Int?) = PrepInfo(20, now - startedAgoMin * 60_000, null, now, 0, chosen)
    val o = Order(
        id = "o1", code = "K7M2P", status = OrderStatus.PREPARING, totalSom = 96_000, serviceFeeSom = 5_000, createdAt = "", createdAtMillis = now - 300_000,
        items = listOf(OrderItem("Lavash katta", 32_000, 2, 64_000), OrderItem("Coca-Cola 1 L", 27_000, 1, 27_000)),
        customerPhone = "+998901234567", addressText = "Beruniy 12", prep = prep(2, 20), allowedActions = setOf(OrderAction.SET_PREP_TIME)
    )
    val since = now - 3_600_000
    check("accepted: prints", shouldPrint(o, null, since, now), true)
    check("on paper already: no", shouldPrint(o, o.receiptSignature(), since, now), false)
    check("time not chosen yet: no", shouldPrint(o.copy(prep = prep(2, null)), null, since, now), false)
    check("new, not accepted: no", shouldPrint(o.copy(status = OrderStatus.WAITING_RESTAURANT), null, since, now), false)
    check("accepted before printing was switched on: no", shouldPrint(o, null, now - 60_000, now), false)
    check("two hours old: no", shouldPrint(o.copy(prep = prep(120, 20)), null, 0, now), false)
    val asking = Shortage(ShortageState.ASKED, emptyList(), emptyList(), null, 96_000, null, 0, 0, false)
    check("the customer is choosing: no", shouldPrint(o.copy(shortage = asking), null, since, now), false)
    val changed = o.copy(items = o.items.take(1), totalSom = 69_000)
    check("the order changed: prints again", shouldPrint(changed, o.receiptSignature(), since, now), true)

    val lines = orderReceipt(o, "Sifat Food", now, updated = false)
    val all = lines.joinToString("\n") { it.text + " " + it.right.orEmpty() }
    check("no phone on paper", "90123" in all || "998" in all, false)
    check("no address on paper", "Beruniy" in all, false)
    check("sums", lines.filter { it.right != null }.map { it.text to it.right }, listOf("Taomlar" to "91 000", "Xizmat" to "5 000", "JAMI" to "96 000 so‘m"))
    check("paid", lines.single { it.boxed }.text, "TO‘LANGAN")
    check("cash", orderReceipt(o.copy(paymentMethod = "CASH", cashDueSom = 88_000), "X", now, false).single { it.boxed }.text, "NAQD: 88 000 so‘m oling")
    check("changed order says so", orderReceipt(changed, "X", now, true).first { it.boxed }.text, "BUYURTMA YANGILANDI")
    check("pickup", orderReceipt(o.copy(pickup = true), "X", now, false).last().text, "Oladi: MIJOZ O‘ZI")

    println("Goods sold by weight")
    val banan = com.dsdelivery.restaurant.data.model.OrderItem("Banan, 500 g", 15_000, 1, 15_000, grams = 500)
    val bodring = com.dsdelivery.restaurant.data.model.OrderItem("Bodring, 200 g (10 000 so‘mlik)", 10_000, 1, 10_000, grams = 200, askedSom = 10_000)
    check("weight and name apart", listOf(banan.amount, banan.title, bodring.amount, bodring.title), listOf("500 g", "Banan", "200 g", "Bodring"))
    check("a comma in the name stays", banan.copy(name = "Tvorog, 5% yog‘li, 1,5 kg", grams = 1500).let { it.amount + "|" + it.title }, "1,5 kg|Tvorog, 5% yog‘li")
    check("by the unit as before", banan.copy(name = "Non, 500 g", grams = null).let { it.amount + "|" + it.title }, "1×|Non, 500 g")
    check("receipt", orderReceipt(o.copy(items = listOf(banan)), "X", now, false).single { it.size == com.dsdelivery.restaurant.data.print.ReceiptLine.Size.DISH }.text, "500 g BANAN")

    println("Lines and dots")
    val len = { s: String -> s.length.toFloat() }
    check("fits", wrap("2 x LAVASH", 20f, len), listOf("2 x LAVASH"))
    check("wraps by words", wrap("1 x HOD DOG O‘RTACHA", 12f, len), listOf("1 x HOD DOG", "O‘RTACHA"))
    check("a long word is cut, not lost", wrap("AB ABCDEFGHIJKL", 5f, len).joinToString("").replace(" ", ""), "ABABCDEFGHIJKL")
    check("empty text", wrap("", 5f, len), listOf(""))

    val width = 16; val rows = EscPos.BAND_ROWS + 2
    val dots = BooleanArray(width * rows).also { it[0] = true; it[15] = true; it[width * (rows - 1) + 8] = true }
    val b = EscPos.picture(dots, width, copies = 1, cut = false)
    check("starts with reset and a picture 2 bytes wide, 128 rows", b.take(10).map { it.toInt() and 0xFF }, listOf(0x1B, 0x40, 0x1D, 0x76, 0x30, 0, 2, 0, 128, 0))
    check("first row bits", listOf(b[10].toInt() and 0xFF, b[11].toInt() and 0xFF), listOf(0x80, 0x01))
    val second = 10 + 2 * 128
    check("second band has 2 rows", b.slice(second until second + 8).map { it.toInt() and 0xFF }, listOf(0x1D, 0x76, 0x30, 0, 2, 0, 2, 0))
    check("last row bit", b[second + 8 + 3].toInt() and 0xFF, 0x80)
    check("whole size", b.size, 2 + 8 + 256 + 8 + 4 + 3)
    check("two copies, cut", EscPos.picture(dots, width, 2, true).size, 2 * (b.size + 4))
    check("paper out", listOf(EscPos.paperIsOut(0x12), EscPos.paperIsOut(0x72), EscPos.paperIsOut(0x1E)), listOf(false, true, false))
    if (failures > 0) { println("$failures failed"); exitProcess(1) }
}
