package com.dsdelivery.restaurant.unitchecks

import com.dsdelivery.restaurant.data.model.DishStatus
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.SaleDraft
import com.dsdelivery.restaurant.data.model.SaleHours
import com.dsdelivery.restaurant.data.model.SaleHoursText
import com.dsdelivery.restaurant.data.model.SaleMode
import com.dsdelivery.restaurant.data.model.SaleNext
import com.dsdelivery.restaurant.data.model.SaleRange
import com.dsdelivery.restaurant.data.model.SaleState
import com.dsdelivery.restaurant.data.model.canHaveHours
import com.dsdelivery.restaurant.data.model.status
import com.dsdelivery.restaurant.data.model.statusDetail
import com.dsdelivery.restaurant.data.model.statusTitle
import kotlin.system.exitProcess

private var failures = 0
private fun check(name: String, actual: Any?, expected: Any?) {
    if (actual == expected) println("  ok   $name") else { failures++; println("  FAIL $name: expected $expected, actual $actual") }
}
private fun dish(sale: SaleState?, isAvailable: Boolean = true, isPackaging: Boolean = false) =
    Product("1", "OSh", null, 35_000, null, null, isAvailable, sale = sale, isPackaging = isPackaging)

fun main() {
    println("Sale hours")
    val all = (1..7).toList()
    fun hours(from: String, to: String, days: List<Int> = all) = SaleHours(listOf(SaleRange(days, from, to)))
    check("from", SaleHoursText.label(hours("11:00", "24:00")), "11:00 dan")
    check("until", SaleHoursText.label(hours("00:00", "11:00")), "11:00 gacha")
    check("between, working days", SaleHoursText.label(hours("09:00", "11:00", (1..6).toList())), "09:00–11:00 • Du–Sh")
    check("no hours", SaleHoursText.label(null), null)
    check("sentence", SaleHoursText.sentence(hours("11:00", "24:00")), "Har kuni 11:00 dan")
    check("one day", SaleHoursText.sentence(hours("00:00", "24:00", listOf(5))), "Ju kun bo‘yi")
    check("days in words", SaleHoursText.daysInWords((1..6).toList()), "yakshanbadan tashqari har kuni")
    check("two days", SaleHoursText.daysInWords(listOf(5, 1)), "dushanba va juma kunlari")

    check("next today", SaleHoursText.nextText(SaleNext(0, 1, "11:00")), "11:00 da yoqiladi")
    check("next tomorrow", SaleHoursText.nextText(SaleNext(1, 2, "11:00")), "Ertaga 11:00 da yoqiladi")
    check("next at midnight", SaleHoursText.nextText(SaleNext(1, 2, "00:00")), "Ertaga yoqiladi")
    check("next weekday", SaleHoursText.nextText(SaleNext(3, 5, "09:00")), "Juma 09:00 da yoqiladi")

    val waiting = dish(SaleState(false, "HOURS", SaleNext(0, 1, "11:00")))
    check("waiting", listOf(waiting.status, waiting.statusTitle, waiting.statusDetail), listOf(DishStatus.WAITING, "Hozir sotilmaydi", "11:00 da yoqiladi"))
    check("sold out", dish(SaleState(false, "SOLD_OUT", SaleNext(1, 2, "11:00"))).statusTitle, "Bugun tugadi")
    check("off", dish(SaleState(false, "OFF"), isAvailable = false).statusDetail, "Siz yoqmaguningizcha")
    check("switched on early", dish(SaleState(true, forced = true)).statusDetail, "Vaqtidan tashqari yoqildi")
    check("older server: only the switch", listOf(dish(null).status, dish(null, isAvailable = false).status, dish(null).canHaveHours), listOf(DishStatus.ON, DishStatus.OFF, false))
    check("packaging has no hours", dish(SaleState(true), isPackaging = true).canHaveHours, false)

    check("draft: from", SaleDraft(SaleMode.FROM, from = "12:00").toHours(), hours("12:00", "24:00"))
    check("draft: until", SaleDraft(SaleMode.UNTIL, until = "11:00").toHours(), hours("00:00", "11:00"))
    check("draft: always", SaleDraft(SaleMode.ALWAYS).toHours(), null)
    check("draft: from midnight every day = always", SaleDraft(SaleMode.FROM, from = "00:00").toHours(), null)
    check("draft: from midnight on Friday stays", SaleDraft(SaleMode.FROM, from = "00:00", days = setOf(5)).toHours(), hours("00:00", "24:00", listOf(5)))
    check("draft: evening to midnight", SaleDraft(SaleMode.RANGES, ranges = listOf("17:00" to "00:00")).toHours(), hours("17:00", "24:00"))
    check("draft: past midnight", SaleDraft(SaleMode.RANGES, ranges = listOf("18:00" to "02:00")).toHours(), hours("18:00", "02:00"))
    check("draft: equal times", SaleDraft(SaleMode.RANGES, ranges = listOf("09:00" to "09:00")).problem, "Boshlanish va tugash vaqti bir xil")
    check("draft: no day", SaleDraft(days = emptySet()).problem, "Kamida bitta kunni tanlang")
    check("draft: fine", SaleDraft().problem, null)
    check("summary", SaleDraft(SaleMode.FROM, from = "12:00").summary("4 ta taom"), "4 ta taom har kuni 12:00 dan sotiladi")
    check("summary of ranges", SaleDraft(SaleMode.RANGES, ranges = listOf("09:00" to "11:00", "17:00" to "20:00")).summary("OSh"), "OSh har kuni 09:00–11:00 da va 17:00–20:00 da sotiladi")
    for (h in listOf(hours("12:00", "24:00"), hours("00:00", "11:00", listOf(1, 2)), hours("17:00", "24:00"), hours("18:00", "02:00"),
        SaleHours(listOf(SaleRange(all, "09:00", "11:00"), SaleRange(all, "17:00", "24:00"))))) check("reopened and saved unchanged ${SaleHoursText.label(h)}", SaleDraft.of(h).toHours(), h)

    if (failures > 0) { println("$failures check(s) failed"); exitProcess(1) }
    println("All sale hours checks passed")
}
