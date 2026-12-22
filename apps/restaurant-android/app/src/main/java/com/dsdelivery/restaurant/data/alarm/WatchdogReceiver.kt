package com.dsdelivery.restaurant.data.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import com.dsdelivery.restaurant.RestaurantApp
import com.dsdelivery.restaurant.data.auth.SessionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * AlarmManager safety net: wakes the process up every ~2 minutes even if an aggressive OEM phone killed WatchService or put it to sleep,
 * restarts WatchService, and runs one immediate poll.
 */
class WatchdogReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as RestaurantApp
        if (app.sessionManager.sessionState.value !is SessionState.LoggedIn || !app.alarm.settings.enabled.value) {
            Watchdog.cancel(context)
            return
        }
        Watchdog.schedule(context)
        WatchService.start(context)

        val pending = goAsync()
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dsrestaurant:watchdog").apply {
            setReferenceCounted(false)
            runCatching { acquire(15_000L) }
        }
        scope.launch {
            try {
                app.alarm.watcher.pollOnceNow()
            } finally {
                if (lock.isHeld) runCatching { lock.release() }
                pending.finish()
            }
        }
    }

    private companion object {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}

object Watchdog {
    private const val ACTION = "com.dsdelivery.restaurant.WATCHDOG"
    private const val REQUEST_CODE = 2010
    const val DEFAULT_INTERVAL_MS = 120_000L

    private fun pendingIntent(context: Context, flags: Int = PendingIntent.FLAG_UPDATE_CURRENT): PendingIntent? =
        PendingIntent.getBroadcast(
            context,
            REQUEST_CODE,
            Intent(context, WatchdogReceiver::class.java).setAction(ACTION),
            flags or PendingIntent.FLAG_IMMUTABLE
        )

    fun schedule(context: Context, delayMs: Long = DEFAULT_INTERVAL_MS) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = pendingIntent(context) ?: return
        val triggerAt = SystemClock.elapsedRealtime() + delayMs.coerceAtLeast(1_000L)
        val canExact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        runCatching {
            if (canExact) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
        }.onFailure {
            runCatching { am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi) }
        }
    }

    fun cancel(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = pendingIntent(context, PendingIntent.FLAG_NO_CREATE) ?: return
        am.cancel(pi)
        pi.cancel()
    }
}
