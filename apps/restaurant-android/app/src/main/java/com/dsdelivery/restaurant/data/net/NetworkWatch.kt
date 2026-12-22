package com.dsdelivery.restaurant.data.net

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.util.Log
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Listens to the phone's internet for as long as the app process lives. When the internet comes back (or Wi-Fi changes to mobile data) the
 * connections of the old network are dead, and a request sent on one of them waits until its timeout. [onReconnect] drops them and asks the server
 * at once, so an order that came during the gap rings within seconds (owner report 2026-12-20: "internet o'chib yonsa zakaz ko'rinmayapti").
 */
class NetworkWatch(private val context: Context, private val onReconnect: () -> Unit) {

    private val detector = ReconnectDetector()

    private val _online = MutableStateFlow(true)
    /** False only when the phone has no network at all. */
    val online: StateFlow<Boolean> = _online.asStateFlow()

    private val _reconnected = MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    /** One event per reconnect, sent after [onReconnect]. */
    val reconnected: SharedFlow<Unit> = _reconnected.asSharedFlow()

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            _online.value = true
            if (detector.onAvailable(network.networkHandle)) fire()
        }

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            if (detector.onValidated(network.networkHandle, capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))) fire()
        }

        override fun onLost(network: Network) {
            detector.onLost(network.networkHandle)
            _online.value = detector.online
        }
    }

    private fun fire() {
        runCatching(onReconnect).onFailure { Log.w("NetworkWatch", "reconnect failed", it) }
        _reconnected.tryEmit(Unit)
    }

    /** Called once from Application.onCreate. Without this callback the app still polls, only slower after a gap. */
    fun start() {
        runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            cm.registerDefaultNetworkCallback(callback)
            _online.value = cm.activeNetwork != null
        }.onFailure { Log.w("NetworkWatch", "no network callback", it) }
    }
}
