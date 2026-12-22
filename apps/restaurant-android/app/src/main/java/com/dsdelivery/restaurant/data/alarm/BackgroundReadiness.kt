package com.dsdelivery.restaurant.data.alarm

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.dsdelivery.restaurant.RestaurantApp

/**
 * Checks everything the phone needs so the kitchen bell can ring reliably even with the screen off or on older/OEM Androids.
 */
data class BackgroundReadiness(
    val notifications: Boolean,
    val battery: Boolean,
    val volume: Boolean,
    val fullScreen: Boolean
) {
    val allGood: Boolean get() = notifications && battery && volume && fullScreen

    companion object {
        fun read(context: Context): BackgroundReadiness {
            val app = context.applicationContext as RestaurantApp
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            val notifier = AlarmNotifier(context)
            return BackgroundReadiness(
                notifications = notifier.canPost(),
                battery = pm.isIgnoringBatteryOptimizations(context.packageName),
                volume = app.alarm.watcher.player.volumeFraction() >= 0.5f,
                fullScreen = notifier.canFullScreen()
            )
        }

        fun openNotificationSettings(context: Context) {
            open(context, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
        }

        fun openBatteryOptimizationDialog(context: Context) {
            val direct = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
            if (open(context, direct)) return
            if (open(context, Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))) return
            openAppDetails(context)
        }

        fun openFullScreenIntentSettings(context: Context) {
            if (Build.VERSION.SDK_INT >= 34) {
                val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
                if (open(context, intent)) return
            }
            openAppDetails(context)
        }

        fun openAppDetails(context: Context) {
            open(context, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
        }

        /**
         * Opens the phone maker's "Autostart / Background app launch" page when present (Xiaomi/Redmi/Poco, Huawei/Honor, Oppo/Realme/OnePlus,
         * Vivo, Samsung, Tecno/Infinix); falls back to App Details if the device has no custom autostart screen.
         */
        fun openOemAutostartSettings(context: Context): Boolean {
            val candidates = listOf(
                ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
                ComponentName("com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"),
                ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
                ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"),
                ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"),
                ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
                ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
                ComponentName("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
                ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"),
                ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"),
                ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
                ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"),
                ComponentName("com.samsung.android.sm", "com.samsung.android.sm.ui.battery.BatteryActivity"),
                ComponentName("com.transsion.phonemaster", "com.itel.autobootmanager.activity.AutoBootMgrActivity"),
                ComponentName("com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity")
            )
            val pm = context.packageManager
            for (cn in candidates) {
                val intent = Intent().setComponent(cn).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                val resolved = pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
                if (resolved != null && open(context, intent)) return true
            }
            openAppDetails(context)
            return false
        }

        private fun open(context: Context, intent: Intent): Boolean {
            return runCatching {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            }.getOrDefault(false)
        }
    }
}
