package com.dsdelivery.courier.core

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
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

    /** Switches between 4s/8m active-delivery tracking and 10s/15m idle tracking cleanly. */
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
            val gpsMs = if (highFrequency) 4_000L else 10_000L
            val gpsMinM = if (highFrequency) 8f else 15f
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
    private fun seedLastKnown() {
        if (!hasPermission()) return
        val gps = runCatching { lm.getLastKnownLocation(LocationManager.GPS_PROVIDER) }.getOrNull()
        val net = runCatching { lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER) }.getOrNull()
        val best = listOfNotNull(gps, net).maxByOrNull { it.time }
        if (best != null && System.currentTimeMillis() - best.time <= FRESH_WINDOW_MS) {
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
        _latest.value = fix
        if (live) runCatching { onLiveFix?.invoke(fix) }
    }

    private fun isMock(loc: Location): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) loc.isMock
        else @Suppress("DEPRECATION") loc.isFromMockProvider

    /** Uses a very recent fix (<= 20 s) if available, otherwise asks the OS for one current location fix. */
    @SuppressLint("MissingPermission")
    suspend fun freshFix(timeoutMs: Long = 10_000L): Pair<GeoFix?, LocationProblem?> {
        if (!hasPermission()) return null to LocationProblem.NO_PERMISSION
        val cur = _latest.value
        if (cur != null && System.currentTimeMillis() - cur.atMs <= FRESH_WINDOW_MS) {
            return cur to null
        }
        val provider = when {
            runCatching { lm.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false) -> LocationManager.GPS_PROVIDER
            runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false) -> LocationManager.NETWORK_PROVIDER
            else -> return null to LocationProblem.NO_PROVIDER
        }
        return suspendCancellableCoroutine { cont ->
            var done = false
            fun finish(fix: GeoFix?, problem: LocationProblem?) {
                if (done) return
                done = true
                if (cont.isActive) cont.resume(fix to problem)
            }
            mainHandler.post {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    runCatching {
                        lm.getCurrentLocation(provider, null, context.mainExecutor) { loc ->
                            if (loc != null) {
                                record(loc, live = true)
                                finish(_latest.value, null)
                            } else {
                                finish(_latest.value, if (_latest.value != null) null else LocationProblem.TIMEOUT)
                            }
                        }
                    }.onFailure { finish(null, LocationProblem.TIMEOUT) }
                } else {
                    val single = LocationListener { loc ->
                        record(loc, live = true)
                        finish(_latest.value, null)
                    }
                    runCatching {
                        @Suppress("DEPRECATION")
                        lm.requestSingleUpdate(provider, single, Looper.getMainLooper())
                    }.onFailure { finish(null, LocationProblem.TIMEOUT) }
                    mainHandler.postDelayed({
                        runCatching { lm.removeUpdates(single) }
                        finish(_latest.value, if (_latest.value != null) null else LocationProblem.TIMEOUT)
                    }, timeoutMs)
                }
                mainHandler.postDelayed({
                    finish(_latest.value, if (_latest.value != null) null else LocationProblem.TIMEOUT)
                }, timeoutMs)
            }
        }
    }

    companion object {
        val PERMISSIONS = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        private const val FRESH_WINDOW_MS = 20_000L
    }
}
