package com.dsdelivery.courier.core

import com.dsdelivery.courier.data.DeliveryInfo
import com.dsdelivery.courier.data.FoodInfo
import com.dsdelivery.courier.data.OfferDto
import com.dsdelivery.courier.data.PaymentInfo
import com.dsdelivery.courier.data.RestaurantInfo
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OfferTrackerTest {

    private fun offer(id: String) = OfferDto(
        id = id,
        deliveryId = "del-1",
        orderCode = "K7M2Q",
        attemptNo = 1,
        roundNo = 1,
        offeredAt = "2026-12-04T10:00:00Z",
        expiresAt = "2026-12-04T10:00:40Z",
        distanceM = 350,
        deliveryFeeSom = 12_000,
        dsShareSom = 2_000,
        courierSom = 10_000,
        payment = PaymentInfo("CARD", 50_000, 0),
        restaurant = RestaurantInfo("r1", "Rest", "Addr", null, null, null, null),
        delivery = DeliveryInfo("Cust addr", null, null, null, null),
        food = FoodInfo(true, "READY", null, 50_000),
    )

    @Test fun `new offer rings immediately and silence mutes until duration passes`() {
        val t = OfferTracker(silenceMs = 15_000L)
        val o = offer("off-1")
        assertTrue(t.update(o, 1_000L))
        t.silence(2_000L)
        assertFalse(t.update(o, 16_999L))
        assertTrue(t.update(o, 17_000L))
    }

    @Test fun `a different offer id rings immediately even while previous was silenced`() {
        val t = OfferTracker(silenceMs = 15_000L)
        t.update(offer("off-1"), 0L)
        t.silence(0L)
        assertTrue(t.update(offer("off-2"), 1_000L))
    }

    @Test fun `clearing offer stops ringing and resets silence`() {
        val t = OfferTracker(silenceMs = 15_000L)
        t.update(offer("off-1"), 0L)
        t.silence(0L)
        assertFalse(t.update(null, 1_000L))
        assertFalse(t.hasPendingOffer())
    }
}
