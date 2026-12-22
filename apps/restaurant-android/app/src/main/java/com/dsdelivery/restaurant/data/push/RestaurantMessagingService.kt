package com.dsdelivery.restaurant.data.push

import android.content.Context
import android.os.PowerManager
import com.dsdelivery.restaurant.RestaurantApp
import com.dsdelivery.restaurant.data.alarm.WatchService
import com.dsdelivery.restaurant.data.alarm.Watchdog
import com.dsdelivery.restaurant.data.auth.SessionState
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.runBlocking

/**
 * Receives high-priority FCM wake pushes when the app is sleeping or was killed by an aggressive OEM battery manager.
 * Immediately restarts [WatchService], refreshes the `new` bucket, and rings the kitchen bell if a new order is waiting.
 */
class RestaurantMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        val app = application as? RestaurantApp ?: return
        if (app.sessionManager.sessionState.value is SessionState.LoggedIn && app.alarm.settings.enabled.value) {
            app.alarm.pushSync.uploadToken(token)
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val app = application as? RestaurantApp ?: return
        if (app.sessionManager.sessionState.value !is SessionState.LoggedIn || !app.alarm.settings.enabled.value) return

        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dsrestaurant:fcm").apply {
            setReferenceCounted(false)
            runCatching { acquire(20_000L) }
        }
        try {
            WatchService.start(applicationContext)
            Watchdog.schedule(applicationContext)
            if (message.data["type"] == "CHAT") {
                runBlocking { app.chats.refresh() }
                return
            }
            val polled = runBlocking { app.alarm.watcher.pollOnceNow() }
            if (!polled && message.data["type"] == "NEW_ORDER") {
                app.alarm.watcher.triggerPushFallback(message.data["orderCode"], message.data["totalSom"])
            }
        } finally {
            if (lock.isHeld) runCatching { lock.release() }
        }
    }
}
