package com.dsdelivery.restaurant

import android.app.Application
import com.dsdelivery.restaurant.data.api.ApiClient
import com.dsdelivery.restaurant.data.alarm.AlarmController
import com.dsdelivery.restaurant.data.alarm.AlarmSettings
import com.dsdelivery.restaurant.data.api.ApiConfig
import com.dsdelivery.restaurant.data.auth.SessionManager
import com.dsdelivery.restaurant.data.chat.ChatCenter
import com.dsdelivery.restaurant.data.net.NetworkWatch
import com.dsdelivery.restaurant.data.auth.SessionState
import com.dsdelivery.restaurant.data.print.PrintCenter
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.dsdelivery.restaurant.data.repository.RestaurantRepositoryImpl
import com.dsdelivery.update.AppUpdater

class RestaurantApp : Application() {

    lateinit var apiConfig: ApiConfig
        private set

    lateinit var sessionManager: SessionManager
        private set

    lateinit var apiClient: ApiClient
        private set

    lateinit var repository: RestaurantRepository
        private set

    /** The kitchen bell: rings while an order waits for the kitchen, with the screen off too (see data/alarm). */
    lateinit var alarm: AlarmController
        private set

    /** Notices that the internet came back or changed (see data/net). */
    lateinit var network: NetworkWatch
        private set

    /** Conversations with DS and about the food (see data/chat). */
    lateinit var chats: ChatCenter
        private set

    /** The Bluetooth receipt printer of this phone (see data/print). */
    lateinit var printer: PrintCenter
        private set

    /** A newer version from the download site, installed over this one. */
    val updater: AppUpdater by lazy { AppUpdater.get(this, "restoran") { alarm.watcher.ringing.value } }

    override fun onCreate() {
        super.onCreate()
        instance = this

        apiConfig = ApiConfig(this)
        sessionManager = SessionManager(this)
        apiClient = ApiClient(apiConfig, sessionManager)
        printer = PrintCenter(this) { (sessionManager.sessionState.value as? SessionState.LoggedIn)?.restaurant?.name ?: "DS Restoran" }
        repository = RestaurantRepositoryImpl(apiClient, sessionManager, printer::onOrders, printer::onReservations)
        alarm = AlarmController(this, repository, AlarmSettings(this))
        network = NetworkWatch(this) {
            apiClient.dropConnections()
            alarm.onReconnect()
        }
        chats = ChatCenter(this, repository, network.reconnected)
        alarm.init()
        alarm.showOnline(network.online)
        network.start()
    }

    companion object {
        lateinit var instance: RestaurantApp
            private set
    }
}
