package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.ReportDayBucketDto
import com.dsdelivery.admin.data.ReportHourBucketDto
import com.dsdelivery.admin.ui.kit.DateSelection
import kotlin.math.abs

/** Pure formatting, chart scaling, and label helpers for DS Admin Reports (JVM-tested). */

data class ReportBarPoint(
    val label: String,
    val detailLabel: String,
    val revenueSom: Long,
    val orders: Int,
    val ratio: Float,
    val isPeak: Boolean,
)

data class ReportScale(
    val unitLabel: String,
    val divisor: Long,
    val peakRevenueSom: Long,
    val points: List<ReportBarPoint>,
)

fun deltaBadgeText(pct: Int?): String? = when {
    pct == null -> null
    pct > 0 -> "+$pct%"
    pct < 0 -> "−${abs(pct)}%"
    else -> "0%"
}

fun deltaTone(pct: Int?): Tone = when {
    pct == null || pct == 0 -> Tone.NEUTRAL
    pct > 0 -> Tone.OK
    else -> Tone.URGENT
}

fun buildHourlyScale(buckets: List<ReportHourBucketDto>): ReportScale {
    val active = buckets.filter { it.hour in 8..23 || it.total > 0 || it.revenueSom > 0 }
    val slice = if (active.isEmpty()) buckets.filter { it.hour in 9..22 } else active
    val maxRev = slice.maxOfOrNull { it.revenueSom } ?: 0L
    val divisor = if (maxRev >= 1_000_000L) 1_000_000L else 1_000L
    val unitLabel = if (divisor >= 1_000_000L) "mln söm" else "ming söm"
    var peakSeen = false
    val points = slice.map { b ->
        val isPeak = maxRev > 0L && b.revenueSom == maxRev && !peakSeen
        if (isPeak) peakSeen = true
        val hh = b.hour.toString().padStart(2, '0')
        ReportBarPoint(
            label = b.hour.toString(),
            detailLabel = "$hh:00 — ${somText(b.revenueSom)} (${b.delivered} ta)",
            revenueSom = b.revenueSom,
            orders = b.delivered,
            ratio = if (maxRev > 0L) (b.revenueSom.toFloat() / maxRev.toFloat()).coerceIn(0f, 1f) else 0f,
            isPeak = isPeak,
        )
    }
    return ReportScale(unitLabel, divisor, maxRev, points)
}

fun buildDailyScale(buckets: List<ReportDayBucketDto>): ReportScale {
    val maxRev = buckets.maxOfOrNull { it.revenueSom } ?: 0L
    val divisor = if (maxRev >= 1_000_000L) 1_000_000L else 1_000L
    val unitLabel = if (divisor >= 1_000_000L) "mln söm" else "ming söm"
    var peakSeen = false
    val points = buckets.map { b ->
        val isPeak = maxRev > 0L && b.revenueSom == maxRev && !peakSeen
        if (isPeak) peakSeen = true
        val shortDay = b.date.takeLast(2)
        ReportBarPoint(
            label = shortDay,
            detailLabel = "${dayTitle(b.date)} — ${somText(b.revenueSom)} (${b.delivered} ta)",
            revenueSom = b.revenueSom,
            orders = b.delivered,
            ratio = if (maxRev > 0L) (b.revenueSom.toFloat() / maxRev.toFloat()).coerceIn(0f, 1f) else 0f,
            isPeak = isPeak,
        )
    }
    return ReportScale(unitLabel, divisor, maxRev, points)
}

fun compactUnitValue(amountSom: Long, divisor: Long): String {
    val v = amountSom.toDouble() / divisor.toDouble()
    return if (v >= 10.0 || v == v.toLong().toDouble()) "${v.toLong()}" else String.format(java.util.Locale.US, "%.1f", v)
}

fun reportCsvFileName(selection: DateSelection): String = when (selection) {
    is DateSelection.All -> "ds-hisobot-hammasi.csv"
    is DateSelection.Range -> if (selection.from == selection.to) {
        "ds-hisobot-${selection.from}.csv"
    } else {
        "ds-hisobot-${selection.from}_${selection.to}.csv"
    }
}
