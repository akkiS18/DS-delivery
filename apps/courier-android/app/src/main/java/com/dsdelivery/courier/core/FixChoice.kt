package com.dsdelivery.courier.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot

/**
 * GPS (3-15 m) and the network (Wi-Fi / mobile towers, 50-200 m) both report positions. Taking simply the latest one threw the courier's
 * arrow 40-60 m away from the street every time the network answered (seen on production 2026-12-12). Pure, so it is unit-tested.
 */
object FixChoice {
    /** Exact enough for the map and for "Yetkazildi". */
    const val EXACT_M = 35f
    /** An unrefreshed GPS point is not trusted for ever, even if nothing contradicts it. */
    private const val KEEP_MAX_MS = 10 * 60_000L

    /** True when [next] is only a rougher guess of the same place as [cur]: the circles of doubt touch, so it does not show a move. */
    fun keepCurrent(cur: GeoFix?, next: GeoFix): Boolean {
        if (cur == null || cur.mock || next.mock) return false
        if (next.accuracyM <= EXACT_M || next.accuracyM <= cur.accuracyM * 1.5f) return false
        if (next.atMs - cur.measuredAtMs > KEEP_MAX_MS) return false
        return meters(cur, next) <= next.accuracyM.toDouble() + cur.accuracyM
    }

    private fun meters(a: GeoFix, b: GeoFix): Double = meters(a.lat, a.lng, b.lat, b.lng)

    internal fun meters(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val my = 111_195.0
        return hypot((lat2 - lat1) * my, (lng2 - lng1) * my * cos(lat1 * PI / 180))
    }
}
