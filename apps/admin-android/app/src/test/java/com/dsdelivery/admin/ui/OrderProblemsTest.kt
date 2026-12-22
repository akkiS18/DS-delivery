package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.AttentionItem
import com.dsdelivery.admin.data.RestaurantRef
import com.dsdelivery.admin.data.TodayOrderCustomer
import com.dsdelivery.admin.data.TodayOrderDelivery
import com.dsdelivery.admin.data.TodayOrderDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The red band: every problem must be shown exactly where it belongs, and none may disappear. */
class OrderProblemsTest {
    private fun order(code: String, restaurant: String = "r1", accepted: Boolean? = false) = TodayOrderDto(
        code = code, createdAt = "2026-12-12T07:03:32Z", status = "PREPARING", stage = "IN_PROGRESS", restaurantName = "Sifat Food", totalSom = 80_000,
        paymentMethod = "CASH", items = null, customer = TodayOrderCustomer(null, null, null, "APP", 0),
        delivery = TodayOrderDelivery("TAXI", "manzil", null, null, null, null, null, null), rating = null, tickets = 0, steps = null,
        restaurantId = restaurant, accepted = accepted,
    )

    private fun item(kind: String, code: String? = null, restaurant: String? = null, severity: String = "CRITICAL", acked: Boolean = false) = AttentionItem(
        key = "$kind:${code ?: restaurant}", kind = kind, severity = severity, title = kind, detail = "", restaurant = restaurant?.let { RestaurantRef(it, "R", null) },
        orderCode = code, since = null, ageSeconds = null, acked = acked, snoozeUntil = null, alarm = true,
    )

    @Test fun `an unaccepted order and its dark restaurant app become one card`() {
        val m = mergeAttention(listOf(order("A"), order("B", "r2")), listOf(item("RESTAURANT_OFFLINE", restaurant = "r1"), item("CASH_UNACCEPTED", "A", "r1")))
        assertEquals(listOf("CASH_UNACCEPTED", "RESTAURANT_OFFLINE"), m.byOrder["A"]?.map { it.kind })
        assertEquals(null, m.byOrder["B"])
        assertTrue(m.rest.isEmpty())
    }

    @Test fun `nothing is lost - items without a running order stay in the list`() {
        val items = listOf(
            item("READY_NO_TAXI", "OLD"), item("MONEY_REVIEW"), item("SUPPORT_TICKET", "A"), item("REFUND_DISPUTED", "A"), item("SOMETHING_NEW", "A"),
            item("RESTAURANT_OFFLINE", restaurant = "r9"), item("RESTAURANT_OFFLINE", restaurant = "r1"),
        )
        val m = mergeAttention(listOf(order("A", accepted = true)), items)
        assertEquals(items, m.rest)
        assertTrue(m.byOrder.isEmpty())
    }

    @Test fun `urgent orders come first and a quieted one after them`() {
        val orders = listOf(order("A"), order("B"), order("C"))
        val m = mergeAttention(orders, listOf(item("ORDER_UNSEEN", "B", acked = true), item("ORDER_UNSEEN", "C")))
        assertEquals(listOf("C", "B", "A"), urgentFirst(orders, m).map { it.code })
    }

    @Test fun `texts of the band`() {
        assertEquals("Joxa taxi · rad etdi", problemDetail("#K7M2P · Joxa taxi · DECLINED"))
        assertEquals("taksi operatori javob bermagan", problemDetail("#K7M2P · taksi operatori javob bermagan · 9 daqiqa"))
        assertEquals("", problemDetail("#K7M2P · 80 000 söm · 6 daqiqa"))
        assertEquals("6:04", waitClock(364))
        assertEquals("2 soat 10 daq", waitClock(7_805))
    }
}
