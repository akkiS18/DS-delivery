package com.dsdelivery.admin.ui

import com.dsdelivery.admin.data.SurgeDto
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class SurgeTextTest {
    @Test fun `the raised price is the server's`() {
        // The same numbers as src/modules/courier/surge.test.ts and km-tariff.test.ts.
        assertEquals(17_500L, surgedSom(14_500, 20))
        assertEquals(11_000L, surgedSom(10_000, 10))
        assertEquals(19_000L, surgedSom(12_500, 50))
        assertEquals(17_000L, surgedSom(14_000, 20))
        assertEquals(0L, surgedSom(0, 20))
    }

    @Test fun `it says until when`() {
        val zone = ZoneId.of("Asia/Tashkent")
        val day = LocalDate.of(2026, 12, 23)
        val s = SurgeDto(20, "LOAD", "3H", "2026-12-23T10:00:00Z", "2026-12-23T13:20:00Z")
        assertEquals(stampOf(s.until, day, zone) + " gaça", surgeUntilText(s, day, zone))
        assertEquals("Özingiz öçirguningizça", surgeUntilText(s.copy(term = "MANUAL", until = null), day, zone))
    }

    @Test fun `an unknown reason reads as the general one`() {
        assertEquals(surgeCustomerText("LOAD"), surgeCustomerText("NEW"))
        assertEquals(3, SURGE_REASONS.map { surgeCustomerText(it.first) }.toSet().size)
    }
}
