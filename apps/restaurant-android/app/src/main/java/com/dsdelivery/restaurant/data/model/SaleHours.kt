package com.dsdelivery.restaurant.data.model

/**
 * A dish's weekly sale hours and what the app says about them (docs/PLAN_DISH_SCHEDULE.md). The SERVER decides whether a dish is on sale and until when
 * ([SaleState]); this file only turns that into words and edits the hours, so the phone's clock is never used. Plain Kotlin: unit-checks/SaleHoursChecks.kt.
 */
data class SaleRange(
    /** 1 = Monday ... 7 = Sunday. */
    val days: List<Int>,
    val from: String,
    /** Not included; "24:00" = the end of the day. */
    val to: String
)

data class SaleHours(val ranges: List<SaleRange>)

data class SaleNext(val dayOffset: Int, val dayOfWeek: Int, val time: String)

data class SaleState(
    val onSale: Boolean,
    /** OFF, SOLD_OUT or HOURS while it is not on sale. */
    val reason: String? = null,
    val next: SaleNext? = null,
    /** Switched on by the staff outside its hours. */
    val forced: Boolean = false,
    val changeInSeconds: Int? = null
)

/** A decision of the staff that ends by itself: "Bugun tugadi", "Hozir yoqish", or taking such a decision back. */
enum class SaleAction { SOLD_OUT_TODAY, ON_NOW, CLEAR }

/** What the card shows next to the switch. */
enum class DishStatus { ON, WAITING, SOLD_OUT, OFF }

object SaleHoursText {
    private val DAY_NAMES = listOf("Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba")
    val DAY_SHORT = listOf("Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya")

    private fun rangeText(from: String, to: String): String = when {
        from == "00:00" && to == "24:00" -> "Kun bo‘yi"
        to == "24:00" -> "$from dan"
        from == "00:00" -> "$to gacha"
        else -> "$from–$to"
    }

    /** "11:00 dan", "11:00 gacha", "09:00–11:00, 17:00–20:00"; with the days when it is not every day. Null = no hours set. */
    fun label(hours: SaleHours?): String? {
        if (hours == null || hours.ranges.isEmpty()) return null
        val times = hours.ranges.map { rangeText(it.from, it.to) }.distinct().joinToString(", ")
        val days = daysOf(hours)
        return if (days.size == 7) times else "$times • ${shortDays(days)}"
    }

    /** "Har kuni 11:00 dan" / "Du–Sh 11:00 dan" / "Doim sotuvda". */
    fun sentence(hours: SaleHours?): String {
        if (hours == null || hours.ranges.isEmpty()) return "Doim sotuvda"
        val times = hours.ranges.map { rangeText(it.from, it.to).replaceFirstChar { c -> c.lowercase() } }.distinct().joinToString(" va ")
        val days = daysOf(hours)
        return "${if (days.size == 7) "Har kuni" else shortDays(days)} $times"
    }

    private fun daysOf(hours: SaleHours): List<Int> = hours.ranges.flatMap { it.days }.distinct().sorted()

    /** "Du–Sh", "Ju", "Du, Ch, Ju". */
    fun shortDays(days: List<Int>): String {
        val d = days.sorted()
        val run = d.size >= 3 && d.last() - d.first() == d.size - 1
        return if (run) "${DAY_SHORT[d.first() - 1]}–${DAY_SHORT[d.last() - 1]}" else d.joinToString(", ") { DAY_SHORT[it - 1] }
    }

    /** "har kuni", "yakshanbadan tashqari har kuni", "dushanba va juma kunlari". */
    fun daysInWords(days: Collection<Int>): String {
        val d = days.sorted()
        if (d.size == 7) return "har kuni"
        if (d.size == 6) return "${DAY_NAMES[(1..7).first { it !in d } - 1].lowercase()}dan tashqari har kuni"
        val names = d.map { DAY_NAMES[it - 1].lowercase() }
        return if (names.size == 1) "${names[0]} kuni" else "${names.dropLast(1).joinToString(", ")} va ${names.last()} kunlari"
    }

    /** "11:00 da yoqiladi", "Ertaga 11:00 da yoqiladi", "Juma 11:00 da yoqiladi". */
    fun nextText(next: SaleNext?): String? {
        if (next == null) return null
        val day = when (next.dayOffset) {
            0 -> ""
            1 -> "Ertaga "
            else -> "${DAY_NAMES[next.dayOfWeek - 1]} "
        }
        // Midnight is not a time anybody in the kitchen waits for: such a dish simply comes back "tomorrow".
        return if (next.time == "00:00" && next.dayOffset > 0) "${day}yoqiladi" else "$day${next.time} da yoqiladi"
    }
}

/** The state of an older server that does not know sale hours is just the switch. */
val Product.onSale: Boolean get() = sale?.onSale ?: isAvailable

val Product.status: DishStatus
    get() = when {
        onSale -> DishStatus.ON
        sale?.reason == "HOURS" -> DishStatus.WAITING
        sale?.reason == "SOLD_OUT" -> DishStatus.SOLD_OUT
        else -> DishStatus.OFF
    }

val Product.statusTitle: String
    get() = when (status) {
        DishStatus.ON -> "Sotuvda"
        DishStatus.WAITING -> "Hozir sotilmaydi"
        DishStatus.SOLD_OUT -> "Bugun tugadi"
        DishStatus.OFF -> "O‘chirilgan"
    }

val Product.statusDetail: String?
    get() = when (status) {
        DishStatus.ON -> if (sale?.forced == true) "Vaqtidan tashqari yoqildi" else null
        DishStatus.WAITING, DishStatus.SOLD_OUT -> SaleHoursText.nextText(sale?.next)
        DishStatus.OFF -> "Siz yoqmaguningizcha"
    }

/** Containers are added by themselves with the dishes: they have no hours and no "Bugun tugadi", only the switch. */
val Product.canHaveHours: Boolean get() = sale != null && !isPackaging

// ---- editing ----

enum class SaleMode { ALWAYS, FROM, UNTIL, RANGES }

/** What the "Sotuv soati" sheet holds while it is being filled in. Times are "HH:MM"; 00:00 as an END means midnight. */
data class SaleDraft(
    val mode: SaleMode = SaleMode.FROM,
    val from: String = "11:00",
    val until: String = "11:00",
    val ranges: List<Pair<String, String>> = listOf("09:00" to "11:00"),
    val days: Set<Int> = ALL_DAYS
) {
    private val spans: List<Pair<String, String>>
        get() = when (mode) {
            SaleMode.ALWAYS -> emptyList()
            SaleMode.FROM -> listOf(from to "24:00")
            SaleMode.UNTIL -> listOf("00:00" to endOf(until))
            SaleMode.RANGES -> ranges.map { (a, b) -> a to endOf(b) }
        }

    /** Why it cannot be saved yet; null = fine. */
    val problem: String?
        get() = when {
            mode == SaleMode.ALWAYS -> null
            days.isEmpty() -> "Kamida bitta kunni tanlang"
            spans.any { (a, b) -> a == b } -> "Boshlanish va tugash vaqti bir xil"
            else -> null
        }

    /** Null = always on sale (the hours are removed). */
    fun toHours(): SaleHours? {
        if (mode == SaleMode.ALWAYS) return null
        val d = days.sorted()
        val list = spans.distinct().map { (a, b) -> SaleRange(d, a, b) }
        return if (d.size == 7 && list.any { it.from == "00:00" && it.to == "24:00" }) null else SaleHours(list)
    }

    /** "4 ta taom har kuni 12:00 dan sotiladi" */
    fun summary(subject: String): String {
        val hours = toHours() ?: return "$subject restoran ochiq paytda doim sotiladi"
        val times = hours.ranges.joinToString(" va ") {
            when {
                it.from == "00:00" && it.to == "24:00" -> "kun bo‘yi"
                it.to == "24:00" -> "${it.from} dan"
                it.from == "00:00" -> "${it.to} gacha"
                else -> "${it.from}–${it.to} da"
            }
        }
        return "$subject ${SaleHoursText.daysInWords(days)} $times sotiladi"
    }

    /** What the customer sees outside the hours. */
    val customerNote: String?
        get() = when {
            toHours() == null -> null
            mode == SaleMode.FROM -> "Undan oldin mijoz kulrang “$from dan” yozuvini ko‘radi"
            mode == SaleMode.UNTIL -> "Keyin mijozga “Tugab qoldi” bo‘lib ko‘rinadi"
            else -> "Boshqa paytda mijozga kulrang ko‘rinadi"
        }

    companion object {
        val ALL_DAYS: Set<Int> = (1..7).toSet()
        const val MAX_RANGES = 8
        private fun endOf(t: String) = if (t == "00:00") "24:00" else t
        private fun shown(t: String) = if (t == "24:00") "00:00" else t

        fun of(hours: SaleHours?): SaleDraft {
            val ranges = hours?.ranges.orEmpty()
            if (ranges.isEmpty()) return SaleDraft()
            val days = ranges.flatMap { it.days }.toSet()
            val one = ranges.singleOrNull()
            return when {
                one != null && one.to == "24:00" && one.from != "00:00" -> SaleDraft(SaleMode.FROM, from = one.from, days = days)
                one != null && one.from == "00:00" && one.to != "24:00" -> SaleDraft(SaleMode.UNTIL, until = one.to, days = days)
                else -> SaleDraft(SaleMode.RANGES, ranges = ranges.map { it.from to shown(it.to) }.distinct(), days = days)
            }
        }
    }
}
