package com.dsdelivery.courier.ui

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.BuildConfig
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.R
import com.dsdelivery.courier.service.DutyService
import kotlinx.coroutines.launch

@Composable
fun SettingsTab(
    readiness: Readiness,
    duty: Boolean,
    onToggleDuty: (Boolean) -> Unit,
    onAskLocationPermission: () -> Unit,
    onReadinessChanged: () -> Unit,
    onSignedOut: () -> Unit,
) {
    val context = LocalContext.current
    val app = CourierApp.instance
    val s = LocalStrings.current
    val lang by app.session.lang.collectAsState()
    val account by app.session.account.collectAsState()
    val scope = rememberCoroutineScope()
    var confirmLogout by remember { mutableStateOf(false) }

    fun open(intent: Intent) {
        runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .onFailure {
                runCatching {
                    context.startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Section(s.settingsLangTitle) {
            LanguageSelectorRow(current = lang, onSelect = { app.session.setLang(it) })
        }

        Section(s.settingsDutyTitle) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (duty) s.settingsDutyOnTitle else s.settingsDutyOffTitle, style = MaterialTheme.typography.titleMedium)
                    Text(
                        if (duty) s.settingsDutyOnHint else s.settingsDutyOffHint,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(checked = duty, onCheckedChange = onToggleDuty)
            }
        }

        Section(s.settingsSignalTitle) {
            Text(s.settingsSignalHint, style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { app.alarm.beepOnce() }, shape = RoundedCornerShape(10.dp)) { Text(s.btnTestSound) }
                OutlinedButton(onClick = { app.alarm.setVolumeFraction(1f); onReadinessChanged() }, shape = RoundedCornerShape(10.dp)) { Text(s.btnMaxVolume) }
            }
        }

        Section(s.settingsReadinessTitle) {
            Check(s.checkGpsPerm, readiness.locationPermission, s.fixAllow) { onAskLocationPermission() }
            Check(s.checkGpsOn, readiness.locationEnabled, s.fixEnable) {
                open(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            }
            Check(s.checkNotifs, readiness.notifications, s.fixEnable) {
                open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
            Check(s.checkVolume, readiness.volume, s.fixMax) { app.alarm.setVolumeFraction(1f); onReadinessChanged() }
            Check(s.checkBattery, readiness.battery, s.fixAllow) {
                open(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")))
            }
            Check(s.checkFullScreen, readiness.fullScreen, s.fixAllow) {
                if (Build.VERSION.SDK_INT >= 34) open(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}")))
            }
            Text(s.phoneTip, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedButton(
                onClick = { open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))) },
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(s.btnOpenAppSettings)
            }
        }

        Section(s.settingsAccountTitle) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Image(
                    painter = painterResource(R.drawable.ic_courier_bag_logo),
                    contentDescription = null,
                    modifier = Modifier.size(48.dp).clip(RoundedCornerShape(12.dp)),
                )
                Column {
                    Text(account?.name ?: "", style = MaterialTheme.typography.titleMedium)
                    Text("${s.phonePrefix}: ${account?.phone ?: ""}", style = MaterialTheme.typography.bodyMedium)
                    if (account != null) {
                        Text(
                            "${s.transportPrefix}: ${transportLabel(account!!.transport, s)}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            OutlinedButton(onClick = { confirmLogout = true }, shape = RoundedCornerShape(10.dp)) { Text(s.btnLogout) }
        }

        Text("${s.appTitle} ${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text(s.logoutTitle) },
            text = { Text(s.logoutBody) },
            confirmButton = {
                TextButton(onClick = {
                    confirmLogout = false
                    scope.launch {
                        app.engine.setDuty(false)
                        app.repository.logout()
                        app.session.clear()
                        app.engine.stop()
                        DutyService.stop(context)
                        onSignedOut()
                    }
                }) { Text(s.logoutConfirm) }
            },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text(s.logoutCancel) } },
        )
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            content()
        }
    }
}

@Composable
private fun Check(label: String, ok: Boolean, fixLabel: String, onFix: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(if (ok) "✅" else "⚠️", modifier = Modifier.padding(end = 10.dp))
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        if (!ok) TextButton(onClick = onFix) { Text(fixLabel) }
    }
    Spacer(Modifier.size(0.dp))
}
