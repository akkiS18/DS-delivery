package com.dsdelivery.admin.ui.kit

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/** Pure LinePOS-style date range helpers (Tashkent calendar day, Monday-first calendar, max 366 days). */

val TASHKENT_ZONE: ZoneId = ZoneId.of("Asia/Tashkent")
const val MAX_DATE_RANGE_DAYS: Long = 366L

fun tashkentToday(): LocalDate = LocalDate.now(TASHKENT_ZONE)

sealed class DateSelection {
    data object All : DateSelection()
    data class Range(val from: LocalDate, val to: LocalDate) : DateSelection() {
        init {
            require(!from.isAfter(to)) { "from must not be after to" }
        }
    }

    fun isAll(): Boolean = this is All

    fun fromKey(): String? = (this as? Range)?.from?.toString()

    fun toKey(): String? = (this as? Range)?.to?.toString()

    fun dayCount(): Long? = (this as? Range)?.let { ChronoUnit.DAYS.between(it.from, it.to) + 1L }

    fun canShiftBackward(): Boolean = this is Range

    fun canShiftForward(today: LocalDate = tashkentToday()): Boolean = this is Range && to.isBefore(today)

    fun shift(direction: Int, today: LocalDate = tashkentToday()): DateSelection {
        if (this !is Range || direction == 0) return this
        val span = ChronoUnit.DAYS.between(from, to) + 1L
        return if (direction < 0) {
            Range(from.minusDays(span), to.minusDays(span))
        } else {
            if (!to.isBefore(today)) return this
            val shiftedTo = to.plusDays(span)
            if (shiftedTo.isAfter(today)) {
                Range(today.minusDays(span - 1L), today)
            } else {
                Range(from.plusDays(span), shiftedTo)
            }
        }
    }

    fun buttonLabel(today: LocalDate = tashkentToday()): String = when (this) {
        is All -> "Hammasi"
        is Range -> when {
            from == today && to == today -> "Bugun"
            from == today.minusDays(1) && to == today.minusDays(1) -> "Keça"
            from == to -> {
                val yr = if (from.year != today.year) " ${from.year}" else ""
                "${from.dayOfMonth} ${shortMonthName(from.monthValue)}$yr"
            }
            from.year == to.year && from.month == to.month -> {
                val yr = if (to.year != today.year) " ${to.year}" else ""
                "${from.dayOfMonth}–${to.dayOfMonth} ${shortMonthName(to.monthValue)}$yr"
            }
            from.year == to.year -> {
                val yr = if (to.year != today.year) " ${to.year}" else ""
                "${from.dayOfMonth} ${shortMonthName(from.monthValue)} – ${to.dayOfMonth} ${shortMonthName(to.monthValue)}$yr"
            }
            else -> "${from.dayOfMonth} ${shortMonthName(from.monthValue)} ${from.year} – ${to.dayOfMonth} ${shortMonthName(to.monthValue)} ${to.year}"
        }
    }

    fun serialize(): String = when (this) {
        is All -> "ALL"
        is Range -> "${from}..${to}"
    }
}

fun parseDateSelection(raw: String, fallback: DateSelection = defaultTodaySelection()): DateSelection {
    if (raw == "ALL") return DateSelection.All
    val parts = raw.split("..")
    if (parts.size != 2) return fallback
    val f = runCatching { LocalDate.parse(parts[0]) }.getOrNull() ?: return fallback
    val t = runCatching { LocalDate.parse(parts[1]) }.getOrNull() ?: return fallback
    return if (f.isAfter(t)) DateSelection.Range(t, f) else DateSelection.Range(f, t)
}

fun defaultTodaySelection(today: LocalDate = tashkentToday()): DateSelection.Range = DateSelection.Range(today, today)

enum class DatePreset(val label: String) {
    TODAY("Bugun"),
    YESTERDAY("Keça"),
    LAST_7("Oxirgi 7 kun"),
    THIS_MONTH("Şu oy"),
    LAST_MONTH("Ötgan oy"),
    ALL("Hammasi"),
}

fun DatePreset.toSelection(today: LocalDate = tashkentToday()): DateSelection = when (this) {
    DatePreset.TODAY -> DateSelection.Range(today, today)
    DatePreset.YESTERDAY -> today.minusDays(1).let { DateSelection.Range(it, it) }
    DatePreset.LAST_7 -> DateSelection.Range(today.minusDays(6), today)
    DatePreset.THIS_MONTH -> DateSelection.Range(today.withDayOfMonth(1), today)
    DatePreset.LAST_MONTH -> {
        val prev = YearMonth.from(today).minusMonths(1)
        DateSelection.Range(prev.atDay(1), prev.atEndOfMonth())
    }
    DatePreset.ALL -> DateSelection.All
}

private val DOT_DATE = DateTimeFormatter.ofPattern("dd.MM.yyyy")

fun rangePreviewText(start: LocalDate?, end: LocalDate?): String {
    if (start == null) return "Sana tanlanmagan"
    val effectiveEnd = end ?: start
    val f = if (start.isAfter(effectiveEnd)) effectiveEnd else start
    val t = if (start.isAfter(effectiveEnd)) start else effectiveEnd
    if (f == t) return "${DOT_DATE.format(f)} (1 kun)"
    val days = ChronoUnit.DAYS.between(f, t) + 1L
    return "${DOT_DATE.format(f)} — ${DOT_DATE.format(t)} ($days kun)"
}

data class CalendarCell(
    val date: LocalDate,
    val inMonth: Boolean,
    val isToday: Boolean,
    val isFuture: Boolean,
)

val WEEKDAY_HEADERS: List<String> = listOf("Du", "Se", "Ço", "Pa", "Ju", "Şa", "Ya")

fun calendarCells(month: YearMonth, today: LocalDate = tashkentToday()): List<CalendarCell> {
    val first = month.atDay(1)
    val mondayOffset = (first.dayOfWeek.value - DayOfWeek.MONDAY.value + 7) % 7
    val gridStart = first.minusDays(mondayOffset.toLong())
    return (0 until 42).map { i ->
        val d = gridStart.plusDays(i.toLong())
        CalendarCell(
            date = d,
            inMonth = d.year == month.year && d.month == month.month,
            isToday = d == today,
            isFuture = d.isAfter(today),
        )
    }
}

data class RangeTapResult(val start: LocalDate?, val end: LocalDate?, val error: String? = null)

fun tapCalendarDay(start: LocalDate?, end: LocalDate?, tapped: LocalDate): RangeTapResult {
    if (start == null || end != null) {
        return RangeTapResult(tapped, null)
    }
    if (tapped.isBefore(start)) {
        return RangeTapResult(tapped, null)
    }
    val days = ChronoUnit.DAYS.between(start, tapped) + 1L
    if (days > MAX_DATE_RANGE_DAYS) {
        return RangeTapResult(start, null, "Oraliq 366 kundan oşmasin.")
    }
    return RangeTapResult(start, tapped)
}

private val FULL_MONTHS = listOf(
    "Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun",
    "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr",
)

private val SHORT_MONTHS = listOf(
    "yan", "fev", "mar", "apr", "may", "iyn",
    "iyl", "avg", "sen", "okt", "noy", "dek",
)

fun fullMonthTitle(month: YearMonth): String = "${FULL_MONTHS[month.monthValue - 1]} ${month.year}"

fun shortMonthName(monthValue: Int): String = SHORT_MONTHS[(monthValue - 1).coerceIn(0, 11)]
