package com.dsdelivery.courier.ui

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.background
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
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.BuildConfig
import com.dsdelivery.courier.CourierApp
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
    val scope = rememberCoroutineScope()
    val account = app.session.account.value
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
        Section("Iş rejimi") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (duty) "Işdaman (yoqilgan)" else "Işda emasman (öçirilgan)", style = MaterialTheme.typography.titleMedium)
                    Text(
                        if (duty) "Ilova fonda joylaşuvingizni yuboradi va yangi taklif kelganda baland ovozda çaladi."
                        else "Yangi buyurtma takliflari kelmaydi.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(checked = duty, onCheckedChange = onToggleDuty)
            }
        }

        Section("Signal") {
            Text("Taklif ovozi telefonning «Budilnik» ovozida çalinadi. Jim rejim uni öçirmaydi.", style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { app.alarm.beepOnce() }) { Text("Ovozni sinaş") }
                OutlinedButton(onClick = { app.alarm.setVolumeFraction(1f); onReadinessChanged() }) { Text("Maksimal ovoz") }
            }
        }

        Section("Tayyorlik") {
            Check("GPS joylaşuv ruxsati", readiness.locationPermission, "Ruxsat beriş") { onAskLocationPermission() }
            Check("Telefonda GPS yoqilgan", readiness.locationEnabled, "Yoqiş") {
                open(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            }
            Check("Bildirişnomalar", readiness.notifications, "Yoqiş") {
                open(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
            Check("Signal ovozi yetarli", readiness.volume, "Maksimal qiliş") { app.alarm.setVolumeFraction(1f); onReadinessChanged() }
            Check("Batareya tejaş öçirilgan", readiness.battery, "Ruxsat beriş") {
                open(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")))
            }
            Check("Qulflangan ekranda töliq oçiliş", readiness.fullScreen, "Ruxsat beriş") {
                if (Build.VERSION.SDK_INT >= 34) open(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}")))
            }
            Text(
                "Maslahat: Xiaomi, Samsung va Huawei telefonlarida Sozlamalar → Ilovalar → DS Kuryer bölimida «Batareya: çeklovsiz» va «Avtoyuklaş»ni yoqing, aks holda ilova 2 daqiqada uxlab qolişi mumkin.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedButton(onClick = { open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))) }) {
                Text("Ilova sozlamalarini oçiş")
            }
        }

        Section("Hisob") {
            Text(account?.name ?: "", style = MaterialTheme.typography.titleMedium)
            Text("Telefon: ${account?.phone ?: ""}", style = MaterialTheme.typography.bodyMedium)
            if (account != null) Text("Transport: ${transportLabel(account.transport)}", style = MaterialTheme.typography.bodyMedium)
            OutlinedButton(onClick = { confirmLogout = true }) { Text("Çiqiş") }
        }

        Text("DS Kuryer ${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("Çiqasizmi?") },
            text = { Text("Çiqsangiz buyurtmalar kelmaydi.") },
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
                }) { Text("Ha, çiqaman") }
            },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("Yöq") } },
        )
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, RoundedCornerShape(16.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        content()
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
