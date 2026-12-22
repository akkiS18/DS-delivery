package com.dsdelivery.restaurant.data.push

import android.content.Context
import com.dsdelivery.restaurant.data.auth.SessionState
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Syncs this phone's FCM token with the backend whenever the restaurant is signed in and on duty.
 * Safely no-ops on builds without google-services.json or on devices without Google Play Services.
 */
class FcmTokenSync(
    private val context: Context,
    private val repository: RestaurantRepository
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun isFirebaseReady(): Boolean =
        runCatching { FirebaseApp.getApps(context).isNotEmpty() }.getOrDefault(false)

    fun syncCurrentToken() {
        if (repository.sessionState.value !is SessionState.LoggedIn) return
        if (!isFirebaseReady()) return
        runCatching {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (!token.isNullOrBlank()) uploadToken(token)
            }
        }
    }

    fun uploadToken(token: String) {
        if (repository.sessionState.value !is SessionState.LoggedIn) return
        scope.launch {
            runCatching { repository.registerPushToken(token) }
        }
    }

    fun clearToken() {
        if (repository.sessionState.value !is SessionState.LoggedIn) return
        scope.launch {
            runCatching { repository.clearPushToken() }
        }
    }
}
