package com.dsdelivery.admin.ui.kit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.YearMonth

class DateRangeTest {
    private val today = LocalDate.of(2026, 12, 17)

    @Test
    fun `presets resolve to expected Tashkent ranges`() {
        assertEquals(DateSelection.Range(today, today), DatePreset.TODAY.toSelection(today))
        assertEquals(DateSelection.Range(today.minusDays(1), today.minusDays(1)), DatePreset.YESTERDAY.toSelection(today))
        assertEquals(DateSelection.Range(LocalDate.of(2026, 12, 11), today), DatePreset.LAST_7.toSelection(today))
        assertEquals(DateSelection.Range(LocalDate.of(2026, 12, 1), today), DatePreset.THIS_MONTH.toSelection(today))
        assertEquals(DateSelection.Range(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 30)), DatePreset.LAST_MONTH.toSelection(today))
        assertEquals(DateSelection.All, DatePreset.ALL.toSelection(today))
    }

    @Test
    fun `buttonLabel formats today, yesterday, single day, same month, cross month, cross year`() {
        assertEquals("Bugun", DateSelection.Range(today, today).buttonLabel(today))
        assertEquals("Keça", DateSelection.Range(today.minusDays(1), today.minusDays(1)).buttonLabel(today))
        assertEquals("Hammasi", DateSelection.All.buttonLabel(today))
        assertEquals("10 dek", DateSelection.Range(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 10)).buttonLabel(today))
        assertEquals("1–15 dek", DateSelection.Range(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 15)).buttonLabel(today))
        assertEquals("25 noy – 5 dek", DateSelection.Range(LocalDate.of(2026, 11, 25), LocalDate.of(2026, 12, 5)).buttonLabel(today))
        assertEquals("28 dek 2025 – 3 yan 2026", DateSelection.Range(LocalDate.of(2025, 12, 28), LocalDate.of(2026, 1, 3)).buttonLabel(today))
    }

    @Test
    fun `shift moves backward by span and clamps forward at today`() {
        val r = DateSelection.Range(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 12)) // 3 days
        assertEquals(DateSelection.Range(LocalDate.of(2026, 12, 7), LocalDate.of(2026, 12, 9)), r.shift(-1, today))
        assertEquals(DateSelection.Range(LocalDate.of(2026, 12, 13), LocalDate.of(2026, 12, 15)), r.shift(+1, today))

        val nearToday = DateSelection.Range(LocalDate.of(2026, 12, 14), LocalDate.of(2026, 12, 16))
        assertTrue(nearToday.canShiftForward(today))
        assertEquals(DateSelection.Range(LocalDate.of(2026, 12, 15), today), nearToday.shift(+1, today))

        val atToday = DateSelection.Range(LocalDate.of(2026, 12, 15), today)
        assertFalse(atToday.canShiftForward(today))
        assertFalse(DateSelection.All.canShiftBackward())
    }

    @Test
    fun `two-tap selection swaps earlier tap to start and enforces 366-day cap`() {
        val t1 = tapCalendarDay(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 5), LocalDate.of(2026, 12, 10))
        assertEquals(LocalDate.of(2026, 12, 10), t1.start)
        assertNull(t1.end)

        val earlier = tapCalendarDay(t1.start, t1.end, LocalDate.of(2026, 12, 3))
        assertEquals(LocalDate.of(2026, 12, 3), earlier.start)
        assertNull(earlier.end)

        val completed = tapCalendarDay(earlier.start, earlier.end, LocalDate.of(2026, 12, 8))
        assertEquals(LocalDate.of(2026, 12, 3), completed.start)
        assertEquals(LocalDate.of(2026, 12, 8), completed.end)
        assertNull(completed.error)

        val tooWide = tapCalendarDay(LocalDate.of(2025, 1, 1), null, LocalDate.of(2026, 1, 2))
        assertNotNull(tooWide.error)
        assertNull(tooWide.end)
    }

    @Test
    fun `calendarCells builds 42 Monday-first cells`() {
        val cells = calendarCells(YearMonth.of(2026, 12), today) // Dec 1 2026 is Tuesday
        assertEquals(42, cells.size)
        assertEquals(LocalDate.of(2026, 11, 30), cells.first().date)
        assertFalse(cells.first().inMonth)
        assertTrue(cells[1].inMonth)
        assertEquals(LocalDate.of(2026, 12, 1), cells[1].date)
        assertTrue(cells.any { it.date == today && it.isToday })
        assertTrue(cells.last().isFuture)
    }

    @Test
    fun `serialize and parseDateSelection roundtrip`() {
        val r = DateSelection.Range(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 15))
        assertEquals(r, parseDateSelection(r.serialize()))
        assertEquals(DateSelection.All, parseDateSelection(DateSelection.All.serialize()))
    }
}
