package com.dsdelivery.courier.core

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

data class GeoFix(
    val lat: Double,
    val lng: Double,
    val accuracyM: Float,
    val atMs: Long,
    val bearing: Float? = null,
    /** K8: metres per second as the phone reports it (null when unknown). */
    val speedMps: Float? = null,
    /** K8: the OS marks this fix as coming from a mock (fake) location app. */
    val mock: Boolean = false,
    /** When this point was really measured; [atMs] also moves on when a rougher point only confirms it. */
    val measuredAtMs: Long = atMs,
)

enum class LocationProblem { NO_PERMISSION, NO_PROVIDER, TIMEOUT }

/**
 * Plain Android LocationManager tracker (no Google Play Services required).
 * Keeps only the latest fix in memory while "Işdaman" is active, and can grab a fresh fix for GPS-checked buttons.
 */
class LocationTracker(private val context: Context) {

    private val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val _latest = MutableStateFlow<GeoFix?>(null)
    val latest: StateFlow<GeoFix?> = _latest.asStateFlow()

    private var listening = false
    private var highFrequency = false
    private val listener = LocationListener { loc -> record(loc, live = true) }

    /** K8: every live fix (not the seeded last-known one) is handed here; the engine keeps the route of an active delivery. */
    @Volatile var onLiveFix: ((GeoFix) -> Unit)? = null

    fun hasPermission(): Boolean =
        PERMISSIONS.any { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }

    fun isProviderEnabled(): Boolean =
        runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }
            .getOrDefault(false)

    /** Switches between 1s/2m active-delivery tracking (the map follows the road smoothly) and 10s/15m idle tracking cleanly. */
    fun setHighFrequency(active: Boolean) {
        if (highFrequency == active) return
        highFrequency = active
        if (listening) {
            mainHandler.post {
                if (!listening) return@post
                runCatching { lm.removeUpdates(listener) }
                listening = false
                startUpdates()
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun startUpdates() {
        if (listening || !hasPermission()) return
        mainHandler.post {
            if (listening || !hasPermission()) return@post
            var attached = false
            val gpsMs = if (highFrequency) 1_000L else 10_000L
            val gpsMinM = if (highFrequency) 2f else 15f
            if (runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)) {
                runCatching {
                    lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, gpsMs, gpsMinM, listener, Looper.getMainLooper())
                    attached = true
                }
            }
            if (runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)) {
                runCatching {
                    lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 15_000L, 25f, listener, Looper.getMainLooper())
                    attached = true
                }
            }
            if (attached) {
                listening = true
                seedLastKnown()
            }
        }
    }

    fun stopUpdates() {
        mainHandler.post {
            if (!listening) return@post
            runCatching { lm.removeUpdates(listener) }
            listening = false
        }
    }

    @SuppressLint("MissingPermission")
    private fun bestLastKnown(maxAgeMs: Long = SEED_WINDOW_MS): Location? {
        if (!hasPermission()) return null
        val gps = runCatching { lm.getLastKnownLocation(LocationManager.GPS_PROVIDER) }.getOrNull()
        val net = runCatching { lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER) }.getOrNull()
        val now = System.currentTimeMillis()
        return listOfNotNull(gps, net)
            .filter { now - it.time <= maxAgeMs }
            .minByOrNull { if (it.hasAccuracy()) it.accuracy else Float.MAX_VALUE }
    }

    @SuppressLint("MissingPermission")
    private fun seedLastKnown() {
        val best = bestLastKnown(SEED_WINDOW_MS)
        if (best != null) {
            record(best)
        }
    }

    private fun record(loc: Location, live: Boolean = false) {
        val fix = GeoFix(
            lat = loc.latitude,
            lng = loc.longitude,
            accuracyM = if (loc.hasAccuracy()) loc.accuracy else Float.MAX_VALUE,
            atMs = System.currentTimeMillis(),
            bearing = if (loc.hasBearing()) loc.bearing else null,
            speedMps = if (loc.hasSpeed()) loc.speed else null,
            mock = isMock(loc),
        )
        val cur = _latest.value
        if (FixChoice.keepCurrent(cur, fix)) {
            _latest.value = cur!!.copy(atMs = fix.atMs)
            return
        }
        _latest.value = fix
        if (live) runCatching { onLiveFix?.invoke(fix) }
    }

    private fun isMock(loc: Location): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) loc.isMock
        else @Suppress("DEPRECATION") loc.isFromMockProvider

    /** Uses a very recent exact fix (<= 20 s) if available, otherwise asks all enabled providers; a rough network answer waits a little for GPS. */
    @SuppressLint("MissingPermission")
    suspend fun freshFix(timeoutMs: Long = 10_000L): Pair<GeoFix?, LocationProblem?> {
        if (!hasPermission()) return null to LocationProblem.NO_PERMISSION
        val cur = _latest.value
        if (cur != null && System.currentTimeMillis() - cur.atMs <= FRESH_WINDOW_MS && cur.accuracyM <= FixChoice.EXACT_M) {
            return cur to null
        }
        val providers = buildList {
            if (runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)) add(LocationManager.GPS_PROVIDER)
            if (runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)) add(LocationManager.NETWORK_PROVIDER)
        }
        if (providers.isEmpty()) return null to LocationProblem.NO_PROVIDER

        return suspendCancellableCoroutine { cont ->
            var done = false
            val signals = mutableListOf<CancellationSignal>()
            val singles = mutableListOf<LocationListener>()

            fun cleanup() {
                signals.forEach { runCatching { it.cancel() } }
                singles.forEach { runCatching { lm.removeUpdates(it) } }
            }

            fun finish(fix: GeoFix?, problem: LocationProblem?) {
                if (done) return
                done = true
                cleanup()
                if (cont.isActive) cont.resume(fix to problem)
            }

            cont.invokeOnCancellation {
                done = true
                mainHandler.post { cleanup() }
            }

            mainHandler.post {
                if (done) return@post
                var failedCount = 0
                var waitingForGps = false
                /** The network answers first, but 50-200 m off: give GPS a few seconds before settling for it. */
                fun onProviderFix(provider: String, loc: Location) {
                    record(loc, live = true)
                    val gotExact = (_latest.value?.accuracyM ?: Float.MAX_VALUE) <= FixChoice.EXACT_M
                    if (gotExact || provider == LocationManager.GPS_PROVIDER || LocationManager.GPS_PROVIDER !in providers || failedCount > 0) {
                        finish(_latest.value, null)
                    } else if (!waitingForGps) {
                        waitingForGps = true
                        mainHandler.postDelayed({ finish(_latest.value, null) }, GPS_WAIT_MS)
                    }
                }
                fun onProviderMiss() {
                    failedCount++
                    if (waitingForGps) {
                        finish(_latest.value, null)
                    } else if (failedCount >= providers.size) {
                        val fallback = _latest.value ?: bestLastKnown(SEED_WINDOW_MS)?.let { loc ->
                            record(loc, live = false)
                            _latest.value
                        }
                        finish(fallback, if (fallback != null) null else LocationProblem.TIMEOUT)
                    }
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    for (provider in providers) {
                        val cs = CancellationSignal()
                        signals.add(cs)
                        val started = runCatching {
                            lm.getCurrentLocation(provider, cs, context.mainExecutor) { loc ->
                                if (done) return@getCurrentLocation
                                if (loc != null) {
                                    onProviderFix(provider, loc)
                                } else {
                                    onProviderMiss()
                                }
                            }
                        }.isSuccess
                        if (!started) onProviderMiss()
                    }
                } else {
                    for (provider in providers) {
                        val single = LocationListener { loc ->
                            if (done) return@LocationListener
                            onProviderFix(provider, loc)
                        }
                        singles.add(single)
                        val started = runCatching {
                            @Suppress("DEPRECATION")
                            lm.requestSingleUpdate(provider, single, Looper.getMainLooper())
                        }.isSuccess
                        if (!started) onProviderMiss()
                    }
                }

                mainHandler.postDelayed({
                    val fallback = _latest.value ?: bestLastKnown(SEED_WINDOW_MS)?.let { loc ->
                        record(loc, live = false)
                        _latest.value
                    }
                    finish(fallback, if (fallback != null) null else LocationProblem.TIMEOUT)
                }, timeoutMs)
            }
        }
    }

    companion object {
        val PERMISSIONS = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        private const val FRESH_WINDOW_MS = 20_000L
        private const val SEED_WINDOW_MS = 60_000L
        private const val GPS_WAIT_MS = 4_000L
    }
}
