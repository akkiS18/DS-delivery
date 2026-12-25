package com.dsdelivery.courier.ui

import com.dsdelivery.courier.data.AddressPriceDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AddressChangeTest {
    private val here = PickedPoint(40.03, 65.66)
    private val price = AddressPriceDto(oldSom = 10_000, newSom = 14_500, arrived = false, roadM = 3200, collectSom = 14_500)

    @Test fun `a price is confirmed only for the place under the pin`() {
        assertEquals(price, priceFor(here, here to price))
        assertNull(priceFor(PickedPoint(40.031, 65.66), here to price))
        assertNull(priceFor(null, here to price))
        assertNull(priceFor(here, null))
    }
}
