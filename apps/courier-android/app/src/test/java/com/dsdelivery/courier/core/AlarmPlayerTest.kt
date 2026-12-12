package com.dsdelivery.courier.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class AlarmPlayerTest {

    @Test
    fun `hornPcm synthesizes two car-horn blasts separated by a 90ms gap`() {
        val pcm = AlarmPlayer.hornPcm()
        val rate = 22_050
        val firstLen = rate * 200 / 1000
        val gapLen = rate * 90 / 1000
        val secondLen = rate * 450 / 1000

        assertEquals(firstLen + gapLen + secondLen, pcm.size)

        val firstPeak = pcm.slice(0 until firstLen).maxOf { abs(it.toInt()) }
        val gapPeak = pcm.slice(firstLen until firstLen + gapLen).maxOf { abs(it.toInt()) }
        val secondPeak = pcm.slice(firstLen + gapLen until pcm.size).maxOf { abs(it.toInt()) }

        assertTrue("first blast should have loud amplitude", firstPeak > 10_000)
        assertEquals("gap between blasts should be silent", 0, gapPeak)
        assertTrue("second blast should have loud amplitude", secondPeak > 10_000)
    }
}
