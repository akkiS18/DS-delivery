package com.dsdelivery.admin.ui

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

/** One position fix from the phone. [accuracyM] is the radius of doubt in metres. */
data class Fix(val lat: Double, val lng: Double, val accuracyM: Float)

/** Why no position came back; the screen turns it into one Uzbek sentence. */
enum class FixProblem { NO_PERMISSION, NO_PROVIDER, TIMEOUT }

/** The phone's position for "add this place here" (no Google Play services needed: the plain Android LocationManager). */
object LocationFinder {
    val permissions = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
    private const val GPS_FALLBACK_MS = 8_000L

    fun hasPermission(context: Context): Boolean =
        permissions.any { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }

    /** Asks for one fix (GPS first, falling back to network indoors). Returns a cancel handle. */
    @SuppressLint("MissingPermission")
    fun current(context: Context, timeoutMs: Long = 20_000, onResult: (Fix?, FixProblem?) -> Unit): () -> Unit {
        if (!hasPermission(context)) { onResult(null, FixProblem.NO_PERMISSION); return {} }
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val gpsOn = lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
        val netOn = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        val primary = when {
            gpsOn -> LocationManager.GPS_PROVIDER
            netOn -> LocationManager.NETWORK_PROVIDER
            else -> { onResult(null, FixProblem.NO_PROVIDER); return {} }
        }
        val willFallback = primary == LocationManager.GPS_PROVIDER && netOn && timeoutMs > GPS_FALLBACK_MS
        var done = false
        val handler = Handler(Looper.getMainLooper())
        val activeSignals = mutableListOf<CancellationSignal>()
        val activeListeners = mutableListOf<LocationListener>()

        fun cleanup() {
            handler.removeCallbacksAndMessages(null)
            activeSignals.forEach { runCatching { it.cancel() } }
            activeSignals.clear()
            activeListeners.forEach { runCatching { lm.removeUpdates(it) } }
            activeListeners.clear()
        }

        fun finish(loc: Location?) {
            if (done) return
            done = true
            cleanup()
            if (loc != null) onResult(Fix(loc.latitude, loc.longitude, if (loc.hasAccuracy()) loc.accuracy else Float.MAX_VALUE), null)
            else onResult(null, FixProblem.TIMEOUT)
        }

        fun requestFrom(provider: String) {
            if (done) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val signal = CancellationSignal()
                activeSignals += signal
                runCatching {
                    lm.getCurrentLocation(provider, signal, context.mainExecutor) { loc ->
                        if (loc != null) finish(loc)
                        else if (!willFallback || provider != LocationManager.GPS_PROVIDER) finish(null)
                    }
                }
            } else {
                val listener = LocationListener { loc -> finish(loc) }
                activeListeners += listener
                @Suppress("DEPRECATION")
                runCatching { lm.requestSingleUpdate(provider, listener, Looper.getMainLooper()) }
            }
        }

        requestFrom(primary)
        if (willFallback) {
            handler.postDelayed({ requestFrom(LocationManager.NETWORK_PROVIDER) }, GPS_FALLBACK_MS)
        }
        handler.postDelayed({ finish(null) }, timeoutMs)
        return {
            if (!done) {
                done = true
                cleanup()
            }
        }
    }
}
