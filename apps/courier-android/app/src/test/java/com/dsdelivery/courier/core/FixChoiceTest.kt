package com.dsdelivery.courier.core

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FixChoiceTest {
    private fun fix(lat: Double, lng: Double, acc: Float, at: Long = 0, mock: Boolean = false) = GeoFix(lat, lng, acc, at, mock = mock)
    private val gps = fix(40.0322283, 65.6574517, 3.1f)

    @Test fun networkGuessesOfTheSamePlaceDoNotMoveTheCourier() { // the real points of 2026-12-12
        assertTrue(FixChoice.keepCurrent(gps, fix(40.0327076, 65.6577524, 100f, 8_000)))
        assertTrue(FixChoice.keepCurrent(gps, fix(40.0322174, 65.6578913, 82.5f, 69_000)))
        assertTrue(FixChoice.keepCurrent(gps, fix(40.0321883, 65.6573183, 196.8f, 90_000)))
        assertTrue(FixChoice.keepCurrent(gps, fix(40.05, 65.70, Float.MAX_VALUE)))
    }

    @Test fun aBetterOrEquallyGoodPointIsTaken() {
        assertFalse(FixChoice.keepCurrent(null, fix(40.03, 65.65, 150f)))
        assertFalse(FixChoice.keepCurrent(gps, fix(40.0322283, 65.6575033, 1.5f)))
        assertFalse(FixChoice.keepCurrent(gps, fix(40.0330, 65.6574517, 11.7f)))
        assertFalse(FixChoice.keepCurrent(fix(40.0322, 65.6574, 90f), fix(40.0323, 65.6575, 100f)))
    }

    @Test fun aRealMoveWithoutGpsIsStillSeen() {
        assertFalse(FixChoice.keepCurrent(gps, fix(40.0342, 65.6574517, 100f, 60_000))) // about 220 m away
    }

    @Test fun anOldGpsPointAndMockPointsAreNotKept() {
        assertFalse(FixChoice.keepCurrent(gps, fix(40.0322283, 65.6574517, 100f, 11 * 60_000L)))
        assertTrue(FixChoice.keepCurrent(gps.copy(atMs = 9 * 60_000L), fix(40.0322283, 65.6574517, 100f, 9 * 60_000L + 1)))
        assertFalse(FixChoice.keepCurrent(gps, fix(40.0322283, 65.6574517, 100f, mock = true)))
    }
}
