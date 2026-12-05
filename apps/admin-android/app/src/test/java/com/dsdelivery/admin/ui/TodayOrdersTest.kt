package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.TodayOrderCustomer
import com.dsdelivery.admin.data.TodayOrderDelivery
import com.dsdelivery.admin.data.TodayOrderDto
import org.junit.Assert.assertEquals
import org.junit.Test

class TodayOrdersTest {

    private fun order(stage: String, mode: String, company: String?, confirmedBy: String?) = TodayOrderDto(
        code = "F2SHK", createdAt = "2026-12-05T07:03:32Z", status = "COMPLETED", stage = stage, restaurantName = "Tengsiz food",
        totalSom = 80_000, paymentMethod = "CASH", items = null,
        customer = TodayOrderCustomer(name = null, phone = null, telegramUserId = null, channel = "TELEGRAM", earlierOrders = 0),
        delivery = TodayOrderDelivery(mode, "manzil", null, null, company, confirmedBy, null, null),
        rating = null, tickets = 0, steps = null,
    )

    @Test fun `delivery line says who delivered or where the order is`() {
        assertEquals("Joxa taxi yetkazdi", deliverySummary(order("DELIVERED", "TAXI", "Joxa taxi", "TAXI")))
        assertEquals("Restoran özi yetkazdi", deliverySummary(order("DELIVERED", "SELF", null, "RESTAURANT")))
        assertEquals("Mijoz olib ketdi", deliverySummary(order("DELIVERED", "PICKUP", null, "RESTAURANT")))
        assertEquals("Taksi: Joxa taxi", deliverySummary(order("IN_PROGRESS", "TAXI", "Joxa taxi", null)))
        assertEquals("Mijoz özi olib ketadi", deliverySummary(order("CANCELLED", "PICKUP", null, null)))
    }

    @Test fun `channel and payment labels`() {
        assertEquals("Telegram (Mini App)", channelLabel("TELEGRAM"))
        assertEquals("Ilova (Android)", channelLabel("APP"))
        assertEquals("naqd", payLabel("CASH"))
        assertEquals("tölov yöq", payLabel(null))
    }
}
