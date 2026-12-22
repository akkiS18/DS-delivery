package com.dsdelivery.courier.ui

import com.dsdelivery.courier.core.GeoFix
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.data.FoodInfo
import com.dsdelivery.courier.data.LandmarkDto
import com.dsdelivery.courier.data.OfferDto
import com.dsdelivery.courier.data.PaymentInfo
import com.dsdelivery.courier.data.RestaurantInfo
import com.dsdelivery.courier.data.DeliveryInfo
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CourierRouteMapTest {
    private fun sampleDelivery(id: String = "d1", status: String = "PICKED_UP"): DeliveryDto = DeliveryDto(
        id = id,
        orderCode = "2045",
        status = status,
        assignedAt = null,
        pickedUpAt = null,
        arrivedAt = null,
        noShowAvailableAt = null,
        deliveredAt = null,
        noShowAt = null,
        deliveryFeeSom = 8000,
        dsShareSom = 1000,
        courierSom = 7000,
        suspiciousDelivery = false,
        deliveredDistanceM = null,
        isTest = false,
        payment = PaymentInfo("CARD", 45000, 0),
        restaurant = RestaurantInfo("r1", "Oshxona", "Markaz", "+998901112233", 40.03, 65.667, null),
        delivery = DeliveryInfo("Paxtachi 12", 40.025, 65.658, "+998904445566", null),
        food = FoodInfo(true, "READY", null, 45000),
        actions = listOf("DELIVERED"),
        deliverBlockedReason = null,
    )

    @Test fun parsesRouteStatsAndRejectsInvalidJson() {
        val s = parseRouteStats("""{"distanceM":1350,"etaMin":4,"deliveryId":"d1","fallbackStraight":false}""")
        assertEquals(RouteStats(1350, 4, "d1", false), s)
        assertNull(parseRouteStats(""))
        assertNull(parseRouteStats("bad-json"))
        assertNull(parseRouteStats("""{"distanceM":-1,"etaMin":4}"""))
    }

    @Test fun formatsRouteDistanceAndSummaryAcrossLanguages() {
        val uz = stringsFor(AppLang.UZ_OLD)
        val ru = stringsFor(AppLang.RU)
        assertEquals("450 m", routeDistance(430, uz))
        assertEquals("1.4 km", routeDistance(1420, uz))
        assertEquals("~4 daq • 1.4 km", routeSummary(RouteStats(1420, 4, null, false), uz))
        assertEquals("~4 мин • 1.4 км", routeSummary(RouteStats(1420, 4, null, false), ru))
    }

    @Test fun buildsPayloadWithCourierOfferAndActiveDeliveries() {
        val fix = GeoFix(40.031, 65.668, 6f, 1000L, bearing = 90f)
        val del = sampleDelivery()
        val off = OfferDto(
            id = "o1",
            deliveryId = "d2",
            orderCode = "3011",
            attemptNo = 1,
            roundNo = 1,
            offeredAt = "2026-12-12T10:00:00Z",
            expiresAt = "2026-12-12T10:00:40Z",
            distanceM = 400,
            deliveryFeeSom = 8000,
            dsShareSom = 1000,
            courierSom = 7000,
            payment = del.payment,
            restaurant = del.restaurant,
            delivery = del.delivery,
            food = del.food,
        )
        val json = JsonParser.parseString(buildCourierRoutePayload(fix, "CAR", off, listOf(del), "d1", 240)).asJsonObject
        assertEquals("CAR", json.get("transport").asString)
        assertEquals(240, json.get("bottomInsetPx").asInt)
        assertEquals("d1", json.get("selectedDeliveryId").asString)
        assertEquals(40.031, json.getAsJsonObject("courier").get("lat").asDouble, 1e-6)
        assertEquals("o1", json.getAsJsonObject("offer").get("id").asString)
        assertEquals(1, json.getAsJsonArray("activeDeliveries").size())
    }

    @Test fun aStandingCourierSendsNoRandomDirection() {
        fun courier(speed: Float?) = JsonParser.parseString(
            buildCourierRoutePayload(GeoFix(40.031, 65.668, 6f, 1000L, bearing = 90f, speedMps = speed), "MOTO", null, emptyList(), null, 0),
        ).asJsonObject.getAsJsonObject("courier")
        assertFalse(courier(0.2f).has("bearing"))
        assertEquals(90.0, courier(6f).get("bearing").asDouble, 1e-6)
        assertEquals(90.0, courier(null).get("bearing").asDouble, 1e-6)
    }

    @Test fun newMapStringsAreNonBlankInAllFourLanguages() {
        AppLang.entries.forEach { lang ->
            val s = stringsFor(lang)
            assertFalse(s.mapRecenter.isBlank())
            assertFalse(s.mapSatellite.isBlank())
            assertFalse(s.mapOtherApps.isBlank())
            assertFalse(s.mapRoutingToPickup.isBlank())
            assertFalse(s.mapRoutingToDropoff.isBlank())
            assertFalse(s.sheetExpand.isBlank())
            assertFalse(s.sheetCollapse.isBlank())
            assertTrue(s.etaMinShort(5).contains("5"))
        }
    }

    @Test fun buildsLandmarksPayloadSafely() {
        val json = JsonParser.parseString(
            buildLandmarksPayload(
                listOf(
                    LandmarkDto("1", "Dehqon Bozori", "MARKET", 40.0308, 65.6591),
                    LandmarkDto("2", "   ", "OTHER", 40.03, 65.66),
                ),
            ),
        ).asJsonObject
        val arr = json.getAsJsonArray("landmarks")
        assertEquals(1, arr.size())
        assertEquals("Dehqon Bozori", arr[0].asJsonObject.get("name").asString)
    }
}
