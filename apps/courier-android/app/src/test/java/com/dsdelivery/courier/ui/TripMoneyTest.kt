package com.dsdelivery.courier.ui

import com.dsdelivery.courier.data.PaymentInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class TripMoneyTest {
    @Test fun cashOrderIsFoodPlusTheWay() {
        val m = tripMoney(PaymentInfo("CASH", 86_000, 105_000, 86_000))
        assertEquals(listOf(86_000, 105_000, 19_000), listOf(m.toRestaurantSom, m.fromCustomerSom, m.waySom))
    }

    @Test fun cardFoodWithTheWayAtTheDoor() {
        val m = tripMoney(PaymentInfo("CASH", 86_000, 19_000, 0))
        assertEquals(listOf(0, 19_000, 19_000), listOf(m.toRestaurantSom, m.fromCustomerSom, m.waySom))
    }

    @Test fun everythingOnTheCardAsksNothing() = assertFalse(tripMoney(PaymentInfo("CARD", 86_000, 0)).hasCash)

    @Test fun steps() = assertEquals(
        listOf(1, 2, 3, 4),
        listOf(tripStep("ASSIGNED", false), tripStep("PICKED_UP", false), tripStep("PICKED_UP", true), tripStep("DELIVERED", true)),
    )
}
