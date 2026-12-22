package com.dsdelivery.courier.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.nio.file.Files

class TrackBufferTest {
    /** Drives north about 11 m every second, like a real courier. */
    private fun fix(atMs: Long, mock: Boolean = false) = GeoFix(40.0 + (atMs % 1_000_000L) / 1000 * 0.0001, 65.66, 8f, atMs, 90f, 11f, mock)

    @Test fun aStandingPhoneAddsNoFalseMetres() {
        val dir = Files.createTempDirectory("track").toFile()
        val now = System.currentTimeMillis()
        val t = TrackBuffer(dir)
        fun still(atMs: Long, shift: Double) = GeoFix(40.03 + shift, 65.66, 8f, atMs)
        t.add(still(now - 90_000, 0.0))
        t.add(still(now - 80_000, 0.00004)) // ~4 m of GPS noise
        t.add(still(now - 70_000, -0.00003))
        assertEquals(1, t.size())
        t.add(still(now - 25_000, 0.00002)) // a minute later one point still comes
        assertEquals(2, t.size())
        t.add(still(now - 20_000, 0.0003)) // ~31 m: a real move
        assertEquals(3, t.size())
        dir.deleteRecursively()
    }

    @Test fun keepsPointsAcrossRestartAndRemovesOnlyWhatWasSent() {
        val dir = Files.createTempDirectory("track").toFile()
        val now = System.currentTimeMillis()
        val a = TrackBuffer(dir)
        a.add(fix(now - 30_000))
        a.add(fix(now - 29_000)) // closer than 4 s to the previous one: skipped
        a.add(fix(now - 20_000, mock = true))
        a.add(fix(now - 10_000))
        assertEquals(3, a.size())

        val b = TrackBuffer(dir) // the app was killed and opened again (no internet meanwhile)
        val batch = b.peek(2)
        assertEquals(listOf(now - 30_000, now - 20_000), batch.map { it.at })
        assertEquals(true, batch[1].mock)
        assertNull(batch[0].mock) // an honest point does not send the field at all
        b.add(fix(now))
        b.removeUpTo(batch.last().at)
        assertEquals(listOf(now - 10_000, now), TrackBuffer(dir).peek(10).map { it.at })

        b.clear()
        assertEquals(0, TrackBuffer(dir).size())
        dir.deleteRecursively()
    }

    @Test fun dropsPointsTheServerWouldRefuseAndCapsTheFile() {
        val dir = Files.createTempDirectory("track").toFile()
        val now = System.currentTimeMillis()
        val t = TrackBuffer(dir)
        t.add(fix(now - TrackBuffer.MAX_AGE_MS - 60_000))
        t.add(fix(now))
        assertEquals(listOf(now), t.peek(10).map { it.at })
        repeat(TrackBuffer.MAX_POINTS + 5) { i -> t.add(fix(now + (i + 1) * 5_000L)) }
        assertEquals(TrackBuffer.MAX_POINTS, TrackBuffer(dir).size())
        dir.deleteRecursively()
    }
}
