package com.dsdelivery.admin.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OfflineMapAssetsTest {
    @Test fun matchesWithAndWithoutTrailingSlash() {
        assertTrue(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles", "GET", "https://api.sultonxoja.uz/"))
        assertTrue(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles", "GET", "https://api.sultonxoja.uz"))
    }

    @Test fun matchesWithQueryOrFragment() {
        assertTrue(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles?v=1", "GET", "https://api.sultonxoja.uz/"))
        assertTrue(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles#x", "GET", "https://api.sultonxoja.uz/"))
        assertTrue(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/map/paxtachi.pmtiles?v=1#x", "GET", "https://api.sultonxoja.uz"))
    }

    @Test fun allowsGetEmptyAndNullMethodsRejectsOthers() {
        val url = "https://api.sultonxoja.uz/app/map/paxtachi.pmtiles"
        val base = "https://api.sultonxoja.uz/"
        assertTrue(isBundledMapAssetRequest(url, "GET", base))
        assertTrue(isBundledMapAssetRequest(url, "get", base))
        assertTrue(isBundledMapAssetRequest(url, null, base))
        assertTrue(isBundledMapAssetRequest(url, "", base))
        assertFalse(isBundledMapAssetRequest(url, "HEAD", base))
        assertFalse(isBundledMapAssetRequest(url, "POST", base))
    }

    @Test fun rejectsOtherHostsPathsAndBlanks() {
        val base = "https://api.sultonxoja.uz/"
        assertFalse(isBundledMapAssetRequest("https://other.example/app/map/paxtachi.pmtiles", "GET", base))
        assertFalse(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/courier-map.html", "GET", base))
        assertFalse(isBundledMapAssetRequest("https://api.sultonxoja.uz/app/map/other.pmtiles", "GET", base))
        assertFalse(isBundledMapAssetRequest(null, "GET", base))
        assertFalse(isBundledMapAssetRequest("", "GET", base))
        assertFalse(isBundledMapAssetRequest("   ", "GET", base))
    }

    @Test fun bundledPagesServeOnlyOurOwnMapFiles() {
        val base = "https://api.sultonxoja.uz/"
        assertEquals("courier-map.html", bundledPagePath("https://api.sultonxoja.uz/app/courier-map.html?x=1", "GET", base))
        assertEquals("zone-editor.html", bundledPagePath("https://api.sultonxoja.uz/app/zone-editor.html", null, base))
        assertEquals("assets/maplibre-gl-worker-CZtFQQIV.mjs", bundledPagePath("https://api.sultonxoja.uz/app/assets/maplibre-gl-worker-CZtFQQIV.mjs", "GET", base))
        assertNull(bundledPagePath("https://api.sultonxoja.uz/app/index.html", "GET", base))
        assertNull(bundledPagePath("https://api.sultonxoja.uz/app/assets/../../secret.js", "GET", base))
        assertNull(bundledPagePath("https://api.sultonxoja.uz/api/v1/admin/today", "GET", base))
        assertNull(bundledPagePath("https://other.example/app/courier-map.html", "GET", base))
        assertNull(bundledPagePath("https://api.sultonxoja.uz/app/courier-map.html", "POST", base))
        assertEquals("text/javascript", bundledPageMime("assets/a.mjs"))
        assertEquals("text/html", bundledPageMime("courier-map.html"))
    }
}
