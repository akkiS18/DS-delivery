package com.dsdelivery.restaurant.ui.screens.operations

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.dsdelivery.restaurant.RestaurantApp
import com.dsdelivery.restaurant.data.alarm.BackgroundReadiness
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.WarningText

/**
 * "Yangi buyurtma signali": the kitchen bell that rings (also with the screen off) until the kitchen answers a new paid order.
 * Self-contained: it reads the app-wide [com.dsdelivery.restaurant.data.alarm.AlarmController], so the screen's callbacks stay unchanged.
 */
@Composable
fun BellSection() {
    if (LocalInspectionMode.current) return
    val context = LocalContext.current
    val alarm = (context.applicationContext as RestaurantApp).alarm
    val enabled by alarm.settings.enabled.collectAsState()
    val quietInCall by alarm.settings.quietInCall.collectAsState()
    var readiness by remember { mutableStateOf(BackgroundReadiness.read(context)) }
    val refreshReadiness = { readiness = BackgroundReadiness.read(context) }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { refreshReadiness() }

    SettingsSection(
        title = "Navbatchilik (faqat shu telefon)",
        footer = "Ish vaqti tugagach shu telefonda o‘chirib qo‘ying: u jim bo‘ladi, chiqib-kirish shart emas. Boshqa telefonlarga va restoranning buyurtma qabuliga ta‘sir qilmaydi. Yoqilgan bo‘lsa, yangi to‘langan buyurtma uchun ilova yopiq yoki ekran o‘chiq bo‘lsa ham qo‘ng‘iroq chalinadi va buyurtmaga javob berilguncha takrorlanadi."
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Shu telefon navbatchilikda", style = MaterialTheme.typography.bodyLarge)
                if (!enabled) Text("O‘chiq: bu telefon jim, yangi buyurtmada qo‘ng‘iroq chalmaydi", style = MaterialTheme.typography.bodyMedium, color = WarningText)
            }
            Switch(
                checked = enabled,
                onCheckedChange = { alarm.settings.setEnabled(it) },
                colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary)
            )
        }
        if (enabled) {
            HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
            Row(
                modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("Suhbat paytida jiringlamasin", style = MaterialTheme.typography.bodyLarge)
                    Text(
                        "Telefon yoki Telegram qo‘ng‘irog‘i tugagach chaladi",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = quietInCall,
                    onCheckedChange = { alarm.settings.setQuietInCall(it) },
                    colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary)
                )
            }
            HorizontalDivider(modifier = Modifier.padding(bottom = 6.dp), color = MaterialTheme.colorScheme.surfaceVariant)
            if (alarm.watcher.player.volumeFraction() <= 0f) {
                Text(
                    "Signal ovozi (budilnik) o‘chiq. Telefonning budilnik ovozini oshiring.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = WarningText,
                    modifier = Modifier.padding(vertical = 4.dp)
                )
            }
            Row(modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { alarm.watcher.player.beepOnce(); refreshReadiness() }, modifier = Modifier.weight(1f)) {
                    Text("Ovozni sinash")
                }
                OutlinedButton(
                    onClick = { BackgroundReadiness.openBatteryOptimizationDialog(context) },
                    modifier = Modifier.weight(1f)
                ) { Text("Batareya sozlamasi") }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 6.dp), color = MaterialTheme.colorScheme.surfaceVariant)
            Text(
                "Fon tayyorligi",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(bottom = 4.dp)
            )
            ReadinessRow("Bildirishnomalar", readiness.notifications, "Yoqish") {
                BackgroundReadiness.openNotificationSettings(context)
            }
            ReadinessRow("Batareya tejash o‘chirilgan", readiness.battery, "Ruxsat berish") {
                BackgroundReadiness.openBatteryOptimizationDialog(context)
            }
            ReadinessRow("Signal ovozi yetarli", readiness.volume, "Maksimal qilish") {
                alarm.watcher.player.setVolumeFraction(1f)
                refreshReadiness()
            }
            if (Build.VERSION.SDK_INT >= 34) {
                ReadinessRow("Qulflangan ekranda ochilish", readiness.fullScreen, "Ruxsat berish") {
                    BackgroundReadiness.openFullScreenIntentSettings(context)
                }
            }
            Text(
                "Eski va arzon telefonlarda (Xiaomi/Redmi, Samsung, Huawei, Oppo, Vivo, Tecno) fonda o‘chib qolmasligi uchun „Avtoyuklash“ni (Autostart) yoqing va Batareyani „Cheklovsiz“ (Unrestricted) qiling.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp, bottom = 6.dp)
            )
            Row(modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { BackgroundReadiness.openOemAutostartSettings(context) }, modifier = Modifier.weight(1f)) {
                    Text("Avtoyuklash")
                }
                OutlinedButton(onClick = { BackgroundReadiness.openAppDetails(context) }, modifier = Modifier.weight(1f)) {
                    Text("Ilova sozlamalari")
                }
            }
        }
    }
}

@Composable
private fun ReadinessRow(label: String, ok: Boolean, fixLabel: String, onFix: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 40.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(if (ok) "✅" else "⚠️", modifier = Modifier.padding(end = 10.dp))
        Text(label, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        if (!ok) TextButton(onClick = onFix) { Text(fixLabel) }
    }
}
