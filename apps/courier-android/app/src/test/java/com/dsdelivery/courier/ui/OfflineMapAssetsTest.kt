package com.dsdelivery.courier.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OfflineMapAssetsTest {
    @Test fun matchesPmtilesAndRoadsAssets() {
        val base = "https://api.sultonxoja.uz/"
        assertEquals(
            "map/paxtachi.pmtiles" to "application/octet-stream",
            bundledDataAssetPath("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles?v=1", "GET", base),
        )
        assertEquals(
            "map/paxtachi-roads.json" to "application/json",
            bundledDataAssetPath("https://api.sultonxoja.uz/app/map/paxtachi-roads.json", null, "https://api.sultonxoja.uz"),
        )
        assertEquals(
            "map/paxtachi-places.json" to "application/json",
            bundledDataAssetPath("https://api.sultonxoja.uz/app/map/paxtachi-places.json", "GET", base),
        )
        assertNull(bundledDataAssetPath("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles", "POST", base))
        assertNull(bundledDataAssetPath("https://other.example/app/map/paxtachi-roads.json", "GET", base))
    }

    @Test fun matchesOnlyCourierRouteWebAssets() {
        val base = "https://api.sultonxoja.uz/"
        assertEquals("courier-route.html", bundledPagePath("https://api.sultonxoja.uz/app/courier-route.html?demo=1", "GET", base))
        assertEquals("assets/courierRoute-123.js", bundledPagePath("https://api.sultonxoja.uz/app/assets/courierRoute-123.js", "GET", base))
        assertEquals("assets/worker.mjs", bundledPagePath("https://api.sultonxoja.uz/app/assets/worker.mjs", "GET", base))
        assertNull(bundledPagePath("https://api.sultonxoja.uz/app/index.html", "GET", base))
        assertNull(bundledPagePath("https://api.sultonxoja.uz/app/assets/../../secret.js", "GET", base))
        assertNull(bundledPagePath("https://other.example/app/courier-route.html", "GET", base))
        assertEquals("text/html", bundledPageMime("courier-route.html"))
        assertEquals("text/css", bundledPageMime("assets/courierRoute.css"))
        assertEquals("text/javascript", bundledPageMime("assets/worker.mjs"))
    }
}
