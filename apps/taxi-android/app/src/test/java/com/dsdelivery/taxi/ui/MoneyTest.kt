package com.dsdelivery.taxi.ui

import com.dsdelivery.taxi.data.RequestDto
import com.google.gson.Gson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MoneyTest {
    private fun request(payment: String, fare: String?): RequestDto = Gson().fromJson(
        """{"id":"1","orderCode":"A7K2M","status":"REQUESTED","payment":$payment${if (fare == null) "" else ""","fare":$fare"""}}""", RequestDto::class.java,
    )
    private val cash = """{"method":"CASH","payRestaurantSom":86000}"""
    private val card = """{"method":"CARD","payRestaurantSom":0}"""
    private fun fare(som: String, by: String) = """{"som":$som,"roadM":4256,"paidBy":"$by","address":"Uy"}"""

    @Test fun cashFoodAndTheWay() =
        assertEquals(TripMoney(true, 19_000, false, 86_000, 105_000), tripMoney(request(cash, fare("19000", "CUSTOMER"))))

    @Test fun cardFoodOnlyTheWayIsTaken() =
        assertEquals(TripMoney(false, 19_000, false, 0, 19_000), tripMoney(request(card, fare("19000", "CUSTOMER"))))

    @Test fun whenDsPaysTheCustomerIsNotAskedForTheWay() {
        assertEquals(0, tripMoney(request(card, fare("19000", "DS"))).fromCustomerSom)
        assertEquals(0, tripMoney(request("""{"method":"CARD","payRestaurantSom":0,"dsPaysTaxi":true}""", null)).fromCustomerSom)
    }

    @Test fun anUnknownPriceIsNeverShownAsATotal() {
        assertNull(tripMoney(request(cash, null)).fromCustomerSom)
        assertNull(tripMoney(request(cash, fare("null", "CUSTOMER"))).fromCustomerSom)
        assertEquals(86_000, tripMoney(request(cash, null)).toRestaurantSom)
    }

    @Test fun distances() = assertEquals(listOf("10 m", "850 m", "1,0 km", "4,3 km", "10,3 km"), listOf(4, 847, 996, 4256, 10_263).map { wayText(it) })
}
