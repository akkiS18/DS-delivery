package com.dsdelivery.courier.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.dsdelivery.courier.CourierApp

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            DutyService.start(context)
        }
    }
}

class SilenceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == ACTION) (context.applicationContext as CourierApp).engine.silence()
    }

    companion object {
        const val ACTION = "com.dsdelivery.courier.SILENCE"
    }
}
