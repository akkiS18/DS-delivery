package com.dsdelivery.courier.service

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.core.Notifier

/** Keeps the courier online in the background while "Işdaman" is on (foreground location service + wake lock). */
class DutyService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val app = application as CourierApp
        if (!app.session.isLoggedIn || !app.session.duty.value) {
            stopSelf()
            return START_NOT_STICKY
        }
        val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, Notifier.ID_DUTY, app.notifier.duty("Yangi buyurtmalarni kutyapman"), type)
        if (wakeLock == null) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dscourier:duty").apply {
                setReferenceCounted(false)
                acquire()
            }
        }
        app.location.startUpdates()
        app.engine.start()
        return START_STICKY
    }

    override fun onDestroy() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        super.onDestroy()
    }

    companion object {
        fun start(context: Context) {
            val app = context.applicationContext as CourierApp
            if (!app.session.isLoggedIn || !app.session.duty.value) return
            runCatching { ContextCompat.startForegroundService(context, Intent(context, DutyService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, DutyService::class.java))
        }
    }
}
