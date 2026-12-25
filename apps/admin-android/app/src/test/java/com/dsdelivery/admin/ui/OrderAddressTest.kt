package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.AddressPriceDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OrderAddressTest {
    @Test fun `a way paid by card asks only for the difference and shows what was paid too much`() {
        fun lines(newSom: Long, collect: Long) = addressPriceLines(AddressPriceDto(14_500, newSom, arrived = false, roadM = 3200, collectSom = collect, onCardSom = 14_500)).joinToString()
        assertTrue(lines(20_000, 5_500).contains("Eşik oldida olinadi: ${somText(5_500)}"))
        assertTrue(lines(14_500, 0).contains("pul olinmaydi"))
        assertTrue(lines(10_000, 0).contains("Ortiqça tölangan: ${somText(4_500)}"))
    }

    @Test fun `says what the price is made of and the whole sum of a cash order`() {
        val cash = addressPriceLines(AddressPriceDto(10_000, 18_500, arrived = true, roadM = 1900, collectSom = 58_500))
        assertEquals(3, cash.size)
        assertTrue(cash[0].contains(somText(10_000)) && cash[1].startsWith("Eski manzilga") && cash[2].contains(somText(58_500)))
        val card = addressPriceLines(AddressPriceDto(null, 14_500, arrived = false, roadM = 3200, collectSom = 14_500))
        assertEquals(listOf("Restorandan yangi manzilgaça hisoblandi."), card)
    }
}
