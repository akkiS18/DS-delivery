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

    @Test fun kmPriceMatchesTheServer() {
        // the same numbers as src/modules/courier/km-tariff.test.ts
        assertEquals(listOf(10_000L, 10_000L, 10_000L, 10_500L, 14_000L), listOf(1000, 2100, 2500, 3000, 4000).map { kmFareSom(it, 3_500, 10_000) })
        assertEquals(listOf(10_000L, 11_500L, 13_500L, 45_000L), listOf(2100, 2500, 3000, 10_000).map { kmFareSom(it, 4_500, 10_000) })
        assertEquals(listOf(0L, 0L, 500L, 500L, 1000L), listOf(0, 249, 250, 749, 750).map { kmFareSom(it, 1_000, 0) })
    }

    @Test fun theDistanceField() {
        assertEquals(listOf(0, 6_000, 6_500, 6_500), listOf("", "6", "6,5", " 6.5 ").map { parseKm(it) })
        listOf("0", "0,4", "101", "abc", "-3", "6,555").forEach { assertNull(it, parseKm(it)) }
        assertEquals(listOf("6", "6,5", "10"), listOf(6_000, 6_500, 10_000).map { kmFieldText(it) })
        assertEquals("Yöl 4,2 km, markaz içida. ", fareWayText(4_180, true))
        assertEquals("", fareWayText(null, null))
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
    // K8
    @Test fun blockTextShowsTheEndOrForever() {
        val utc = java.time.ZoneOffset.UTC
        assertNull(blockText(null, utc))
        assertEquals("Bloklangan: 06.12 14:05 gaça", blockText("2026-12-06T14:05:00Z", utc))
        assertEquals("Bloklangan (admin oçgunça)", blockText("2100-01-01T00:00:00.000Z", utc))
    }

    @Test fun lostDebtIsTheFoodOnCardOnlyAndRouteTextIsShort() {
        assertEquals(85_000L, defaultLostDebtSom("CARD", 85_000))
        assertEquals(0L, defaultLostDebtSom("CASH", 85_000))
        assertEquals("13 daq", minutesText(754))
        assertEquals("1 soat 2 daq", minutesText(3_700))
        assertEquals("640 m", distanceText(640))
        assertEquals("2,5 km", distanceText(2_450))
        assertEquals(
            "Restoranga: 5 daq, 1,2 km • Mijozga: 12 daq, 3,4 km • ört. 21 km/soat • uziliş 2 daq",
            routeSummaryText(com.dsdelivery.admin.data.CourierDeliveryStatsDto(1_200, 3_400, 300, 720, 21.4, 40.0, 120, 150)),
        )
        assertEquals("Taom bilan yöqoldi", strikeKindLabel("LOST_WITH_ORDER"))
        assertEquals(5, MANUAL_STRIKE_KINDS.size)
    }
    @Test fun courierMapPayloadSendsOnlyPlacedCouriers() {
        val money = com.dsdelivery.admin.data.BoardMoneyDto(20_000, 3_000, 17_000, 0, 20_000)
        val placed = com.dsdelivery.admin.data.BoardCourierDto(
            "a", "Aziz", "+998901234567", "MOTO", true, "DELIVERING", null, null,
            com.dsdelivery.admin.data.BoardPointDto(40.03, 65.66, "2026-12-05T12:00:00Z", 4), emptyList(), 2, money,
        )
        val off = placed.copy(id = "b", name = "Bek", state = "OFF", position = null, activeCount = 0)
        val totals = com.dsdelivery.admin.data.CourierBoardTotalsDto(2, 1, 1, 2, 20_000, 3_000, 17_000, 20_000)
        val json = courierMapPayload(com.dsdelivery.admin.data.CourierBoardResponse("2026-12-05T12:00:00Z", totals, listOf(placed, off), emptyList()))
        assertEquals("""{"couriers":[{"id":"a","name":"Aziz","state":"DELIVERING","lat":40.03,"lng":65.66,"ageSec":4,"orders":2}],"zones":[]}""", json)
        assertEquals("Yetkazmoqda" to Tone.INFO, boardStateLabel("DELIVERING"))
        assertEquals("GPS hozir", gpsAgeText(4))
        assertEquals("GPS 2 daq oldin", gpsAgeText(100))
    }
}
