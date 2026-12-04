package com.dsdelivery.admin.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

class CourierTextTest {
    @Test fun dsShareMatchesTheServerRounding() {
        // the owner's examples (src/modules/courier/pricing.test.ts has the same numbers)
        assertEquals(1_000L, dsShareSom(8_000, 15))
        assertEquals(2_000L, dsShareSom(12_000, 15))
        assertEquals(2_000L, dsShareSom(10_000, 15))
        assertEquals(1_000L, dsShareSom(9_000, 15))
        assertEquals(0L, dsShareSom(3_000, 15))
        assertEquals(1_000L, dsShareSom(1_000, 50))
        assertEquals(0L, dsShareSom(16_000, 0))
    }

    @Test fun phonesAreNormalizedLikeTheServer() {
        assertEquals("+998901234567", normalizeUzPhone("+998 90 123 45 67"))
        assertEquals("+998901234567", normalizeUzPhone("90 123-45-67"))
        assertEquals("+998901234567", normalizeUzPhone("998901234567"))
        assertNull(normalizeUzPhone("12345"))
        assertNull(normalizeUzPhone("+7 912 345 67 89"))
        assertEquals("+998 90 123 45 67", phoneText("+998901234567"))
    }

    @Test fun somFieldsAcceptSpacesAndRefuseText() {
        assertEquals(300_000L, parseSom("300 000"))
        assertNull(parseSom("  "))
        assertEquals(-1L, parseSom("300k"))
    }

    @Test fun lastSeen() {
        val now = Instant.parse("2026-11-29T12:00:00Z")
        assertEquals("Hozir ilovada" to true, lastSeenText("2026-11-29T11:57:00Z", now))
        assertEquals("20 daqiqa oldin körilgan" to false, lastSeenText("2026-11-29T11:40:00Z", now))
        assertEquals("2 kun oldin körilgan" to false, lastSeenText("2026-11-27T11:00:00Z", now))
        assertNull(lastSeenText(null, now))
    }
}
