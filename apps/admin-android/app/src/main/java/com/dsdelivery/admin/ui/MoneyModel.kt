package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.MoneyResponse
import com.dsdelivery.admin.data.PayoutRestaurantDto
import com.dsdelivery.admin.data.PayoutsResponse
import com.dsdelivery.admin.data.RefundRowDto
import com.dsdelivery.admin.data.RefundsResponse
import com.dsdelivery.admin.data.ReviewDto
import com.dsdelivery.admin.data.StaleDto
import com.dsdelivery.admin.data.StatementDto
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

// What stands on which tab of "Pul" (mockup approved by the owner on 2026-12-12). Pure Kotlin: no Compose, tested in MoneyModelTest.

/** The four tabs of "Pul", in the order they are swiped. */
enum class MoneyTab(val label: String) { FIRST("Avval şular"), TO_PAY("Siz ötkazasiz"), TO_GET("Sizga ötkazadi"), MORE("Yana") }

/** How far back payouts are looked at: the server's own limit. An unpaid day must not drop off the list after a week. */
const val PAYOUT_DAYS = 31

/** One transfer to make: what one restaurant has to get for one day. */
data class DayPayout(val date: String, val row: PayoutRestaurantDto)

data class MoneyHome(
    /** The customer paid, the bank confirmed it, and the restaurant has not answered: nobody is cooking. */
    val stale: List<StaleDto>,
    /** Refunds the administrator has to send now; the ones the customer says never arrived come first. */
    val refunds: List<RefundRowDto>,
    val reviews: List<ReviewDto>,
    /** Marked as transferred, but the amount of that day moved afterwards. */
    val changed: List<DayPayout>,
    val toPay: List<DayPayout>,
    val toGet: List<StatementDto>,
) {
    val firstCount: Int get() = stale.size + refunds.size + reviews.size + changed.size
    val payoutsSom: Long get() = toPay.sumOf { it.row.payableSom }
    /** Everything that leaves the administrator's card: payouts and refunds. */
    val giveSom: Long get() = payoutsSom + refunds.sumOf { it.amountSom() }
    val giveCount: Int get() = toPay.size + refunds.size
    val getSom: Long get() = toGet.sumOf { it.due.amountSom }
}

fun RefundRowDto.amountSom(): Long = approvedSom ?: paidSom

/** Unpaid days, oldest first: the restaurant that waits longest is on top. A day with nothing (or less than nothing) to pay is not a transfer. */
fun unpaidDays(payouts: PayoutsResponse?): List<DayPayout> =
    payouts?.days.orEmpty().flatMap { d -> d.restaurants.filter { it.paid == null && it.payableSom > 0 }.map { DayPayout(d.date, it) } }
        .sortedWith(compareBy({ it.date }, { it.row.name }))

fun moneyHome(money: MoneyResponse?, payouts: PayoutsResponse?, refunds: RefundsResponse?, statements: List<StatementDto>?): MoneyHome = MoneyHome(
    stale = money?.stale.orEmpty().sortedBy { it.matchedAt },
    refunds = refunds?.open.orEmpty().filter { it.canSend }.sortedWith(compareBy({ it.status != "DISPUTED" }, { it.requestedAt })),
    reviews = money?.reviews.orEmpty(),
    changed = payouts?.days.orEmpty().flatMap { d -> d.restaurants.filter { it.paid != null && it.paid.amountSom != it.payableSom }.map { DayPayout(d.date, it) } },
    toPay = unpaidDays(payouts),
    toGet = statements.orEmpty().filter { it.due.count > 0 && it.due.amountSom > 0 }.sortedByDescending { it.due.amountSom },
)

/** "35 000 söm ortiqça ketgan" / "kam ketgan": what a transfer that no longer matches means. */
fun paidDifference(paidSom: Long, payableSom: Long): String {
    val d = paidSom - payableSom
    return if (d > 0) "${somText(d)} ortiqça ketgan" else "${somText(-d)} kam ketgan"
}

private val MONTHS = listOf("yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr")

/** "2026-12-11" -> "11-dekabr". */
fun dayName(date: LocalDate): String = "${date.dayOfMonth}-${MONTHS[date.monthValue - 1]}"

/** "Bugun, 12-dekabr", "Keça, 11-dekabr", "9-dekabr". */
fun dayTitle(key: String, today: LocalDate = LocalDate.now()): String {
    val day = runCatching { LocalDate.parse(key) }.getOrNull() ?: return key
    return when (day) {
        today -> "Bugun, ${dayName(day)}"
        today.minusDays(1) -> "Keça, ${dayName(day)}"
        else -> dayName(day)
    }
}

/** The short form on a card: "Keça", "9-dekabr". Today is not over, so its amount can still grow. */
fun dayShort(key: String, today: LocalDate = LocalDate.now()): String {
    val day = runCatching { LocalDate.parse(key) }.getOrNull() ?: return key
    return when (day) {
        today -> "Bugun (tugamagan)"
        today.minusDays(1) -> "Keça"
        else -> dayName(day)
    }
}

/** How a restaurant's commission arrived. The note the server keeps is written from it, so nothing has to be typed. */
enum class SettleWay(val label: String) { CARD("Kartaga keldi"), CASH("Naqd berdi") }

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")
fun settleNote(way: SettleWay, at: LocalDateTime = LocalDateTime.now()): String = "${way.label}, ${dayName(at.toLocalDate())} ${CLOCK.format(at)}"

/** The bank reference of a refund: 4-64 characters with a digit (the server checks the same). */
fun referenceOk(text: String): Boolean = text.trim().length in 4..64 && text.any { it.isDigit() }

/** Refused because of what was typed: the sheet stays open with the text. Any other refusal means the numbers on screen are old. */
fun keepsSheetOpen(error: String?): Boolean = error in setOf("NOTE_INVALID", "REFERENCE_INVALID", "REFERENCE_USED", "ACTION_INVALID", "CARD_NUMBER_INVALID")

/** "8600 1234 5678 9012": read in fours, as on the card. */
fun groupCard(number: String): String = number.chunked(4).joinToString(" ")

/** The digits of what was typed or pasted ("8600-1234 5678 9012"), never more than a card has. */
fun cardDigits(text: String): String = text.filter { it in '0'..'9' }.take(16)

/** The four steps of a refund: asked, agreed, sent, arrived. Red = the administrator's turn, or the money did not arrive. */
fun refundDots(status: String, requestedAt: String?, decidedAt: String?, sentAt: String?, confirmedAt: String?): List<Dot> {
    fun at(iso: String?) = stampOf(iso).ifEmpty { "–" }
    val asked = Dot("Sörov", at(requestedAt), DotState.DONE)
    val agreed = Dot("Rozilik", at(decidedAt), DotState.DONE)
    val sent = Dot("Yuboriş", at(sentAt), DotState.DONE)
    val sendLater = Dot("Yuboriş", "–", DotState.FUTURE)
    val arriveLater = Dot("Keldi", "–", DotState.FUTURE)
    return when (status) {
        "REQUESTED" -> listOf(asked, Dot("Rozilik", "kutyapti", DotState.CURRENT), sendLater, arriveLater)
        "APPROVED" -> listOf(asked, agreed, Dot("Yuboriş", "sizdan", DotState.URGENT), arriveLater)
        "SENT" -> listOf(asked, agreed, sent, Dot("Keldi", "kutyapti", DotState.CURRENT))
        "DISPUTED" -> listOf(asked, agreed, sent, Dot("Keldi", "kelmadi", DotState.URGENT))
        "CONFIRMED" -> listOf(asked, agreed, sent, Dot("Keldi", at(confirmedAt), DotState.DELIVERED))
        "REJECTED" -> listOf(asked, Dot("Rad etildi", at(decidedAt), DotState.CANCELLED), sendLater, arriveLater)
        else -> emptyList()
    }
}

// ---- Navigation inside "Pul" ----

enum class MoneyPage(val title: String) {
    HISTORY("Ötkazmalar tarixi"), REFUNDS("Qaytarişlar"), COMMISSION("Komissiya"), CARDS("Kartalar"), COURIERS("Kuryerlar puli"),
    PAYOUT("Ötkazma"), REFUND("Qaytariş"),
}

/** One opened screen. [id] is the restaurant (PAYOUT) or the refund (REFUND); [title] and [phone] are for the top bar. */
data class MoneyRoute(val page: MoneyPage, val id: String = "", val date: String = "", val title: String = page.title, val phone: String = "") {
    fun flat(): List<String> = listOf(page.name, id, date, title, phone)

    companion object {
        fun payout(p: DayPayout) = MoneyRoute(MoneyPage.PAYOUT, id = p.row.restaurantId, date = p.date, title = p.row.name, phone = p.row.phone.orEmpty())
        fun refund(r: RefundRowDto) = MoneyRoute(MoneyPage.REFUND, id = r.id, title = "Qaytariş #${r.number}")
        fun unflat(parts: List<String>): List<MoneyRoute> =
            parts.chunked(5).mapNotNull { p -> MoneyPage.values().find { it.name == p[0] }?.takeIf { p.size == 5 }?.let { MoneyRoute(it, p[1], p[2], p[3], p[4]) } }
    }
}

/** Where a link from another screen leads: one of the tabs, or one of the screens listed under "Yana". */
data class MoneyTarget(val tab: MoneyTab, val page: MoneyPage? = null)
