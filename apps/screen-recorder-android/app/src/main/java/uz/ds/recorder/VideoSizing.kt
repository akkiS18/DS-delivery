package uz.ds.recorder

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** What MediaRecorder is told to produce. */
data class VideoSpec(val width: Int, val height: Int, val fps: Int, val bitRate: Int)

/**
 * Pure sizing rules (no Android classes, so they are unit-tested on the JVM).
 *
 * The video is always portrait: the screen's short side becomes the width. It is scaled down so the short side is
 * at most [targetShort] (1080 or 720), never scaled up, and both sides are even (H.264 needs even sizes).
 * If the phone's encoder rejects that size (older chips stop at 1920 px), it keeps shrinking by 5 % until the encoder
 * accepts it.
 */
object VideoSizing {
    const val FPS = 30
    const val MIN_BIT_RATE = 2_000_000
    const val MAX_BIT_RATE = 10_000_000

    fun compute(
        screenWidth: Int,
        screenHeight: Int,
        targetShort: Int,
        fps: Int = FPS,
        encoderMaxBitRate: Int = Int.MAX_VALUE,
        isSupported: (width: Int, height: Int) -> Boolean = { _, _ -> true },
    ): VideoSpec {
        require(screenWidth > 0 && screenHeight > 0) { "screen size unknown" }
        val shortSide = min(screenWidth, screenHeight)
        val longSide = max(screenWidth, screenHeight)

        var scale = min(1.0, targetShort.toDouble() / shortSide)
        var width = even(shortSide * scale)
        var height = even(longSide * scale)
        var tries = 0
        while (!isSupported(width, height) && width > 320 && tries < 40) {
            scale *= 0.95
            width = even(shortSide * scale)
            height = even(longSide * scale)
            tries++
        }
        val bitRate = min(bitRateFor(width, height, fps), encoderMaxBitRate)
        return VideoSpec(width, height, fps, bitRate)
    }

    /** About 0.13 bits per pixel: 1080x1920 -> ~8 Mbps, 1080x2400 -> 10 Mbps, 720x1600 -> ~4.5 Mbps. */
    fun bitRateFor(width: Int, height: Int, fps: Int): Int {
        val raw = (width.toLong() * height * fps * 0.13).toLong()
        return raw.coerceIn(MIN_BIT_RATE.toLong(), MAX_BIT_RATE.toLong()).toInt()
    }

    /** Rounds to the nearest whole pixel, then down to an even number (at least 2). */
    fun even(value: Double): Int {
        val rounded = value.roundToInt()
        return max(2, rounded - rounded % 2)
    }

    /** "DS_20261211_153005.mp4" */
    fun fileName(now: Date = Date()): String =
        "DS_" + SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(now) + ".mp4"
}
