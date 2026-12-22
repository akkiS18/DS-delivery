package com.dsdelivery.admin.data

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UiCacheTest {
    @Test fun storesAndClearsScreenPayloads() {
        val cache = UiCache()
        val stats = CourierStatsResponse(7, 3, emptyMap(), emptyList(), emptyList())
        cache.putCourierStats(7, stats)
        cache.commission = emptyList()
        cache.putSlideImage("s1:1", byteArrayOf(1, 2, 3))

        assertEquals(stats, cache.courierStats(7))
        assertEquals(emptyList<StatementDto>(), cache.commission)
        assertArrayEquals(byteArrayOf(1, 2, 3), cache.slideImage("s1:1"))

        cache.clear()
        assertNull(cache.courierStats(7))
        assertNull(cache.commission)
        assertNull(cache.slideImage("s1:1"))
    }

    @Test fun evictsLeastRecentlyUsedSlideImagesBeyondCap() {
        val cache = UiCache()
        for (i in 1..UiCache.MAX_SLIDE_IMAGES) {
            cache.putSlideImage("k$i", byteArrayOf(i.toByte()))
        }
        // Touch k1 so k2 becomes the eldest entry.
        assertArrayEquals(byteArrayOf(1), cache.slideImage("k1"))
        cache.putSlideImage("extra", byteArrayOf(99))

        assertArrayEquals(byteArrayOf(1), cache.slideImage("k1"))
        assertNull(cache.slideImage("k2"))
        assertArrayEquals(byteArrayOf(99), cache.slideImage("extra"))
    }
}
