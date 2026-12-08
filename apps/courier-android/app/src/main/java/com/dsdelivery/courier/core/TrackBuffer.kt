package com.dsdelivery.courier.core

import com.dsdelivery.courier.data.TrackPointDto
import com.google.gson.Gson
import java.io.File

/**
 * K8: keeps the route of an active delivery on the phone until the server has it.
 * Points survive no internet, airplane mode and an app restart (one small file in app storage).
 * The server keeps only points inside this courier's own delivery windows; idle time is never recorded.
 */
class TrackBuffer(dir: File) {

    private val file = File(dir, FILE_NAME)
    private val gson = Gson()
    private val points = ArrayDeque<TrackPointDto>()

    init {
        load()
    }

    @Synchronized
    fun size(): Int = points.size

    @Synchronized
    fun add(fix: GeoFix) {
        val last = points.lastOrNull()
        if (last != null && fix.atMs - last.at < MIN_STEP_MS) return
        val p = TrackPointDto(
            lat = fix.lat,
            lng = fix.lng,
            at = fix.atMs,
            accuracy = fix.accuracyM.takeIf { it.isFinite() && it >= 0f && it <= 100_000f },
            speed = fix.speedMps?.takeIf { it.isFinite() && it >= 0f && it <= 200f },
            heading = fix.bearing?.takeIf { it.isFinite() && it >= 0f && it <= 360f },
            mock = if (fix.mock) true else null,
        )
        points.addLast(p)
        if (points.size > MAX_POINTS) {
            while (points.size > MAX_POINTS) points.removeFirst()
            rewrite()
        } else {
            runCatching { file.appendText(gson.toJson(p) + "\n") }
        }
    }

    /** Oldest points first, at most [max]; points older than the server accepts are dropped here. */
    @Synchronized
    fun peek(max: Int): List<TrackPointDto> {
        if (dropOld(System.currentTimeMillis())) rewrite()
        return points.take(max)
    }

    /** Removes what the server has answered for (accepted or refused for good). New points added meanwhile stay. */
    @Synchronized
    fun removeUpTo(lastSentAt: Long) {
        val before = points.size
        points.removeAll { it.at <= lastSentAt }
        if (points.size != before) rewrite()
    }

    @Synchronized
    fun clear() {
        points.clear()
        runCatching { file.delete() }
    }

    private fun dropOld(nowMs: Long): Boolean {
        val before = points.size
        points.removeAll { nowMs - it.at > MAX_AGE_MS }
        return points.size != before
    }

    private fun load() {
        val lines = runCatching { if (file.exists()) file.readLines() else emptyList() }.getOrDefault(emptyList())
        for (line in lines) {
            if (line.isBlank()) continue
            runCatching { gson.fromJson(line, TrackPointDto::class.java) }.getOrNull()?.let { points.addLast(it) }
        }
        while (points.size > MAX_POINTS) points.removeFirst()
        dropOld(System.currentTimeMillis())
        rewrite()
    }

    private fun rewrite() {
        runCatching {
            if (points.isEmpty()) {
                file.delete()
            } else {
                val tmp = File(file.parentFile, "$FILE_NAME.tmp")
                tmp.writeText(points.joinToString("\n", postfix = "\n") { gson.toJson(it) })
                if (!tmp.renameTo(file)) {
                    file.delete()
                    tmp.renameTo(file)
                }
            }
            Unit
        }
    }

    companion object {
        private const val FILE_NAME = "track-buffer.jsonl"
        /** About 3 h of driving at one point per 4 s. */
        const val MAX_POINTS = 3_000
        /** The server refuses points older than 24 h. */
        const val MAX_AGE_MS = 23L * 3_600_000L
        /** The tracker can deliver GPS and network fixes close together; one point per 2 s is plenty. */
        const val MIN_STEP_MS = 2_000L
        /** Server limit per request (TRACK_BATCH_MAX). */
        const val BATCH = 500
    }
}
