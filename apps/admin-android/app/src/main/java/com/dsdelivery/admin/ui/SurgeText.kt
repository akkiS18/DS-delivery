package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.SurgeDto
import java.time.LocalDate
import java.time.ZoneId

/** Texts and sums of "Ortiqça yuklama"; the same rules as src/modules/courier/surge.ts. */
val SURGE_PERCENTS: List<Int> = listOf(10, 20, 30, 50)
val SURGE_REASONS: List<Pair<String, String>> = listOf("LOAD" to "Ortiqça yuklama", "FUEL" to "Yoqilği tanqis", "WEATHER" to "Yomon ob-havo")
val SURGE_TERMS: List<Pair<String, String>> = listOf("1H" to "1 soat", "3H" to "3 soat", "DAY" to "Bugun oxirigaça", "MANUAL" to "Özim öçiraman")

/** What the customer reads under the price. */
fun surgeCustomerText(reason: String): String = when (reason) {
    "FUEL" -> "Yoqilği tanqisligi sababli narx baland"
    "WEATHER" -> "Yomon ob-havo sababli narx baland"
    else -> "Ortiqça yuklama sababli narx baland"
}

/** The raised price: to the nearest 500 (half up), never below the normal one. */
fun surgedSom(priceSom: Long, percent: Int): Long = maxOf(priceSom, (priceSom * (100 + percent) + 25_000) / 50_000 * 500)

fun surgeUntilText(s: SurgeDto, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault()): String =
    s.until?.let { "${stampOf(it, today, zone)} gaça" } ?: "Özingiz öçirguningizça"
