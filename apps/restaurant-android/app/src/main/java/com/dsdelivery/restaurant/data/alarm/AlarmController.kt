package com.dsdelivery.restaurant.data.alarm

import android.content.Context
import android.content.SharedPreferences
import com.dsdelivery.restaurant.data.auth.SessionState
import com.dsdelivery.restaurant.data.push.FcmTokenSync
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch

/** The switches of the kitchen bell, remembered on the phone: the bell itself (default ON) and "not while I am on a call". */
class AlarmSettings(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("alarm_settings", Context.MODE_PRIVATE)
    private val _enabled = MutableStateFlow(prefs.getBoolean(KEY_ENABLED, true))
    val enabled: StateFlow<Boolean> = _enabled

    fun setEnabled(on: Boolean) {
        prefs.edit().putBoolean(KEY_ENABLED, on).apply()
        _enabled.value = on
    }

    private val _quietInCall = MutableStateFlow(prefs.getBoolean(KEY_QUIET_IN_CALL, true))
    /** Hold the bell while somebody talks on this phone (default ON, owner request 2026-12-22). See [CallQuiet]. */
    val quietInCall: StateFlow<Boolean> = _quietInCall

    fun setQuietInCall(on: Boolean) {
        prefs.edit().putBoolean(KEY_QUIET_IN_CALL, on).apply()
        _quietInCall.value = on
    }

    private companion object {
        const val KEY_ENABLED = "enabled"
        const val KEY_QUIET_IN_CALL = "quiet_in_call"
    }
}

/**
 * Keeps the bell running exactly while a restaurant is signed in and the bell is switched on: it starts the [OrderWatcher] and the foreground
 * service that keeps the process alive, and stops both on logout (including a 401 that cleared the session) or when the switch is turned off.
 */
class AlarmController(
    private val context: Context,
    private val repository: RestaurantRepository,
    val settings: AlarmSettings
) {
    val watcher = OrderWatcher(context, repository, settings.quietInCall)
    val pushSync = FcmTokenSync(context, repository)
    private val sessionState = repository.sessionState
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    fun init() {
        scope.launch {
            var wasLoggedOut = false
            sessionState.collect { state ->
                // A fresh sign-in on this phone puts it on duty (like the taxi app); an app start with a saved session keeps the choice made earlier.
                if (state is SessionState.LoggedIn && wasLoggedOut) settings.setEnabled(true)
                wasLoggedOut = state is SessionState.LoggedOut
                refresh()
            }
        }
        scope.launch { settings.enabled.collect { refresh() } }
    }

    /** The internet came back: ask for orders now (not after the next timeout) and repeat the push token upload that may have failed offline. */
    fun onReconnect() {
        if (sessionState.value !is SessionState.LoggedIn || !settings.enabled.value) return
        watcher.restartNow()
        WatchService.start(context)
        pushSync.syncCurrentToken()
    }

    /** Keeps the permanent notification honest: without internet it says that orders are not arriving. */
    fun showOnline(online: StateFlow<Boolean>) {
        scope.launch {
            online.drop(1).collect { on ->
                if (sessionState.value is SessionState.LoggedIn && settings.enabled.value) AlarmNotifier(context).updateWatching(on)
            }
        }
    }

    /** Idempotent: brings the watcher and the service in line with "signed in AND switched on". */
    fun refresh() {
        val loggedIn = sessionState.value is SessionState.LoggedIn
        if (loggedIn && settings.enabled.value) {
            watcher.start()
            WatchService.start(context)
            Watchdog.schedule(context)
            pushSync.syncCurrentToken()
        } else {
            watcher.stop()
            WatchService.stop(context)
            if (loggedIn) pushSync.clearToken()
        }
    }
}
