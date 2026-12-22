package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.ReportDayBucketDto
import com.dsdelivery.admin.data.ReportHourBucketDto
import com.dsdelivery.admin.ui.kit.DateSelection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class ReportModelTest {
    @Test
    fun `deltaBadgeText and deltaTone format signed percentages`() {
        assertNull(deltaBadgeText(null))
        assertEquals("+12%", deltaBadgeText(12))
        assertEquals("−5%", deltaBadgeText(-5))
        assertEquals("0%", deltaBadgeText(0))

        assertEquals(Tone.OK, deltaTone(12))
        assertEquals(Tone.URGENT, deltaTone(-5))
        assertEquals(Tone.NEUTRAL, deltaTone(0))
        assertEquals(Tone.NEUTRAL, deltaTone(null))
    }

    @Test
    fun `deliveryModeLabel translates known modes`() {
        assertEquals("Taksi", deliveryModeLabel("TAXI"))
        assertEquals("DS Kuryer", deliveryModeLabel("COURIER"))
        assertEquals("Restoran özi yetkazadi", deliveryModeLabel("SELF"))
        assertEquals("Mijoz özi olib ketadi", deliveryModeLabel("PICKUP"))
    }

    @Test
    fun `buildHourlyScale selects mln unit above 1M and marks single peak`() {
        val buckets = (0..23).map { h ->
            ReportHourBucketDto(
                hour = h,
                total = if (h == 12 || h == 19) 4 else 0,
                delivered = if (h == 12 || h == 19) 4 else 0,
                revenueSom = if (h == 12 || h == 19) 1_500_000L else 0L,
            )
        }
        val scale = buildHourlyScale(buckets)
        assertEquals("mln söm", scale.unitLabel)
        assertEquals(1_500_000L, scale.peakRevenueSom)
        assertEquals(1, scale.points.count { it.isPeak })
        assertTrue(scale.points.first { it.label == "12" }.isPeak)
        assertEquals("1.5", compactUnitValue(1_500_000L, scale.divisor))
    }

    @Test
    fun `buildDailyScale computes daily bars and ratios`() {
        val days = listOf(
            ReportDayBucketDto("2026-12-14", 3, 2, 1, 200_000L, 10_000L),
            ReportDayBucketDto("2026-12-15", 5, 4, 1, 400_000L, 20_000L),
        )
        val scale = buildDailyScale(days)
        assertEquals("ming söm", scale.unitLabel)
        assertEquals(0.5f, scale.points[0].ratio, 0.001f)
        assertEquals(1.0f, scale.points[1].ratio, 0.001f)
        assertTrue(scale.points[1].isPeak)
    }

    @Test
    fun `reportCsvFileName matches selection`() {
        assertEquals("ds-hisobot-hammasi.csv", reportCsvFileName(DateSelection.All))
        val d = LocalDate.of(2026, 12, 15)
        assertEquals("ds-hisobot-2026-12-15.csv", reportCsvFileName(DateSelection.Range(d, d)))
        assertEquals(
            "ds-hisobot-2026-12-01_2026-12-15.csv",
            reportCsvFileName(DateSelection.Range(LocalDate.of(2026, 12, 1), d)),
        )
    }
}
