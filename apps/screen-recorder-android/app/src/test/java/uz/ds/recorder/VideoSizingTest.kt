package uz.ds.recorder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class VideoSizingTest {

    @Test
    fun fullHdPhoneAt1080pKeepsNativeSize() {
        val spec = VideoSizing.compute(1080, 2400, 1080)
        assertEquals(1080, spec.width)
        assertEquals(2400, spec.height)
        assertEquals(30, spec.fps)
        assertEquals(10_000_000, spec.bitRate)
    }

    @Test
    fun landscapeNumbersStillGivePortraitVideo() {
        val spec = VideoSizing.compute(2400, 1080, 1080)
        assertEquals(1080, spec.width)
        assertEquals(2400, spec.height)
    }

    @Test
    fun highResPhoneIsScaledDownTo1080Wide() {
        // 1440x3200 (QHD+) -> 1080x2400
        val spec = VideoSizing.compute(1440, 3200, 1080)
        assertEquals(1080, spec.width)
        assertEquals(2400, spec.height)
    }

    @Test
    fun option720pScalesAndKeepsEvenSizes() {
        val spec = VideoSizing.compute(1080, 2340, 720)
        assertEquals(720, spec.width)
        assertEquals(1560, spec.height)
        assertTrue(spec.bitRate in 2_000_000..5_000_000)
    }

    @Test
    fun oddResultIsMadeEven() {
        // 720x1544 at 720 target stays native; 1080x2341 has an odd side
        val spec = VideoSizing.compute(1080, 2341, 1080)
        assertEquals(0, spec.height % 2)
        assertEquals(2340, spec.height)
    }

    @Test
    fun smallScreenIsNeverUpscaled() {
        val spec = VideoSizing.compute(720, 1280, 1080)
        assertEquals(720, spec.width)
        assertEquals(1280, spec.height)
    }

    @Test
    fun shrinksUntilTheEncoderAcceptsTheSize() {
        // An older encoder that stops at 1920 px on either side.
        val spec = VideoSizing.compute(1080, 2400, 1080) { w, h -> w <= 1920 && h <= 1920 }
        assertTrue(spec.height <= 1920)
        assertEquals(0, spec.width % 2)
        assertEquals(0, spec.height % 2)
        // Aspect ratio is kept (within rounding).
        assertEquals(2400.0 / 1080.0, spec.height.toDouble() / spec.width, 0.01)
    }

    @Test
    fun bitRateRespectsEncoderLimit() {
        val spec = VideoSizing.compute(1080, 2400, 1080, encoderMaxBitRate = 6_000_000)
        assertEquals(6_000_000, spec.bitRate)
    }

    @Test
    fun bitRateAround8MbpsFor1080x1920() {
        val bitRate = VideoSizing.bitRateFor(1080, 1920, 30)
        assertTrue(bitRate in 7_500_000..8_500_000)
    }

    @Test
    fun fileNameHasDateAndTime() {
        val cal = Calendar.getInstance().apply { set(2026, Calendar.DECEMBER, 11, 15, 30, 5) }
        assertEquals("DS_20261211_153005.mp4", VideoSizing.fileName(cal.time))
    }
}
