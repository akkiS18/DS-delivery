package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.CountSumDto
import com.dsdelivery.admin.data.MoneyResponse
import com.dsdelivery.admin.data.PaidDto
import com.dsdelivery.admin.data.PayoutDayDto
import com.dsdelivery.admin.data.PayoutRestaurantDto
import com.dsdelivery.admin.data.PayoutsResponse
import com.dsdelivery.admin.data.RefundRowDto
import com.dsdelivery.admin.data.RefundsResponse
import com.dsdelivery.admin.data.ReviewDto
import com.dsdelivery.admin.data.StaleDto
import com.dsdelivery.admin.data.StatementDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

class MoneyModelTest {
    private fun pay(name: String, som: Long, paid: Long? = null) = PayoutRestaurantDto(
        restaurantId = "r-$name", name = name, orders = 2, collectedSom = som + 10_000, commissionSom = 10_000, refundsSom = 0, payableSom = som,
        paid = paid?.let { PaidDto(it, "2026-12-11T18:00:00Z") },
    )
    private fun day(date: String, vararg rows: PayoutRestaurantDto) = PayoutDayDto(date, rows.toList(), rows.sumOf { it.payableSom })
    private fun refund(id: String, status: String, canSend: Boolean, at: String, approved: Long? = null) = RefundRowDto(
        id = id, number = 1, orderCode = "AAAAA", restaurantName = "Sifat Food", status = status, kind = "X", paidSom = 55_000, approvedSom = approved,
        requestedAt = at, lastAt = at, canConfirm = false, canSend = canSend,
    )
    @Test fun theTransferCardIsTypedAnyWayAndShownInFours() {
        assertEquals("8600123456789012", cardDigits("8600-1234 5678 9012 34"))
        assertEquals("8600 1234 5678 9012", groupCard("8600123456789012"))
        assertEquals("8600 12", groupCard("860012"))
        assertEquals(listOf("9012"), payCards("8600123456789012", listOf("1111")))
        assertEquals(listOf("1111"), payCards(null, listOf("1111")))
    }

    private fun owes(name: String, count: Int, som: Long) = StatementDto("r-$name", name, CountSumDto(count, som), CountSumDto(0, 0), CountSumDto(3, 15_000))

    @Test fun everyThingStandsOnItsOwnTab() {
        val m = moneyHome(
            MoneyResponse(
                reviews = listOf(ReviewDto("i1", "4417", 47_000, "2026-12-12T08:12:00Z", null, null, "?", "GMAIL", null)),
                stale = listOf(StaleDto("Q8L5D", "Tengsiz food", 92_000, "2026-12-12T08:00:00Z")), actions = emptyList(),
            ),
            PayoutsResponse(
                listOf(
                    day("2026-12-12", pay("Asl", 40_000)), day("2026-12-11", pay("Sifat Food", 292_000), pay("Bobosher", 90_000, paid = 90_000), pay("Minus", -5_000)),
                    day("2026-12-10", pay("Sifat Food", 186_000, paid = 221_000)), day("2026-11-20", pay("Tengsiz food", 10_000)),
                ),
                emptyList(), "",
            ),
            RefundsResponse(
                open = listOf(
                    refund("late", "APPROVED", true, "2026-12-11T10:00:00Z", approved = 50_000), refund("wait", "REQUESTED", false, "2026-12-10T10:00:00Z"),
                    refund("angry", "DISPUTED", true, "2026-12-12T10:00:00Z"),
                ),
                recent = emptyList(),
            ),
            listOf(owes("Bobosher", 9, 45_000), owes("Asl Market", 16, 80_000), owes("Yangi", 0, 0)),
        )
        assertEquals(listOf("angry", "late"), m.refunds.map { it.id }) // "never arrived" first; a refund the restaurant has not answered is not his turn
        assertEquals(listOf("2026-12-10"), m.changed.map { it.date })
        assertEquals(1 + 2 + 1 + 1, m.firstCount)
        assertEquals(listOf("2026-11-20", "2026-12-11", "2026-12-12"), m.toPay.map { it.date }) // the longest waiting one is first, also after a week
        assertEquals(342_000L, m.payoutsSom)
        assertEquals(342_000L + 50_000L + 55_000L, m.giveSom)
        assertEquals(5, m.giveCount)
        assertEquals(listOf("Asl Market", "Bobosher"), m.toGet.map { it.name })
        assertEquals(125_000L, m.getSom)
    }

    @Test fun nothingLoadedIsAnEmptyHome() {
        val m = moneyHome(null, null, null, null)
        assertEquals(0, m.firstCount + m.giveCount + m.toGet.size)
        assertEquals(0L, m.giveSom + m.getSom)
    }

    @Test fun differenceSaysWhichWay() {
        assertEquals("35 000 söm ortiqça ketgan", paidDifference(221_000, 186_000))
        assertEquals("5 000 söm kam ketgan", paidDifference(45_000, 50_000))
    }

    @Test fun daysAreNamed() {
        val today = LocalDate.of(2026, 12, 12)
        assertEquals("Bugun, 12-dekabr", dayTitle("2026-12-12", today))
        assertEquals("Keça, 11-dekabr", dayTitle("2026-12-11", today))
        assertEquals("30-noyabr", dayTitle("2026-11-30", today))
        assertEquals("x", dayTitle("x", today))
        assertEquals("Keça", dayShort("2026-12-11", today))
        assertEquals("Bugun (tugamagan)", dayShort("2026-12-12", today))
    }

    @Test fun theWrittenNoteIsLongEnoughForTheServer() {
        for (w in SettleWay.values()) assertTrue(settleNote(w, LocalDateTime.of(2026, 5, 1, 9, 5)).length in 10..300)
        assertEquals("Kartaga keldi, 12-dekabr 14:30", settleNote(SettleWay.CARD, LocalDateTime.of(2026, 12, 12, 14, 30)))
    }

    @Test fun referenceNeedsADigit() {
        assertTrue(referenceOk("84 1207"))
        assertFalse(referenceOk("123"))
        assertFalse(referenceOk("abcdef"))
        assertFalse(referenceOk("1".repeat(65)))
    }

    @Test fun onlyTypingMistakesKeepTheSheet() {
        assertTrue(keepsSheetOpen("REFERENCE_USED"))
        assertTrue(keepsSheetOpen("CARD_NUMBER_INVALID"))
        assertFalse(keepsSheetOpen("CHANGED"))
        assertFalse(keepsSheetOpen("ALREADY_PAID"))
        assertFalse(keepsSheetOpen(null))
    }

    @Test fun refundStepsShowWhoseTurnItIs() {
        fun dots(s: String) = refundDots(s, "2026-12-12T05:20:00Z", "2026-12-12T05:34:00Z", null, null)
        assertEquals(DotState.URGENT, dots("APPROVED")[2].state)
        assertEquals("sizdan", dots("APPROVED")[2].note)
        assertEquals(DotState.CURRENT, dots("REQUESTED")[1].state)
        assertEquals(DotState.URGENT, dots("DISPUTED")[3].state)
        assertEquals(DotState.DELIVERED, dots("CONFIRMED")[3].state)
        assertEquals(DotState.CANCELLED, dots("REJECTED")[1].state)
        assertTrue(dots("NEW_STATUS").isEmpty())
    }

    @Test fun openScreensSurviveASavedState() {
        val routes = listOf(MoneyRoute(MoneyPage.HISTORY), MoneyRoute(MoneyPage.PAYOUT, "r1", "2026-12-11", "Sifat Food", "+998901112233"))
        assertEquals(routes, MoneyRoute.unflat(routes.flatMap { it.flat() }))
        assertEquals(emptyList<MoneyRoute>(), MoneyRoute.unflat(listOf("GONE", "", "", "", "")))
    }
}
