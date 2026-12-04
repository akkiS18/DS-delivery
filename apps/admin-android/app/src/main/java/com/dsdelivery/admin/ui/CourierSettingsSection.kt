package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CourierSettingsDto
import com.dsdelivery.admin.data.CourierSettingsPatch
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.launch

private enum class SwitchAsk { MODE_ON, MODE_OFF, TAXI_ON, TAXI_OFF, PLATFORM_CARDS }

/** Yana > Kuryerlar > Sozlama: the courier mode, the taxi backup, DS share, when the offer goes out, the default cash limit. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun CourierSettingsSection(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var settings by remember { mutableStateOf<CourierSettingsDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<SwitchAsk?>(null) }

    suspend fun load() {
        when (val r = app.repository.courierSettings()) {
            is ApiResult.Ok -> { settings = r.data.settings; offline = false }
            is ApiResult.Unauthorized -> app.watcher.signOutLocally()
            else -> offline = true
        }
    }
    LaunchedEffect(Unit) { load() }

    fun save(patch: CourierSettingsPatch, done: String) {
        if (saving) return
        saving = true
        scope.launch {
            val res = unwrapCourier(app.repository.setCourierSettings(patch), onMessage)
            saving = false
            if (res != null) { settings = res.settings; onMessage(done) } else load()
        }
    }

    PullRefresh(onRefresh = { scope.launch { load() } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            val s = settings
            if (s == null) { item { ListPlaceholder(offline) { scope.launch { load() } } }; return@LazyColumn }

            item {
                AdminCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Kuryer rejimi", style = MaterialTheme.typography.titleMedium)
                            Text(
                                if (s.modeEnabled) "Yoqilgan" else "Öçirilgan: buyurtmalar hozirgiday taksi orqali",
                                style = MaterialTheme.typography.bodyMedium, color = if (s.modeEnabled) OkColor else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Switch(checked = s.modeEnabled, enabled = !saving, onCheckedChange = { ask = if (it) SwitchAsk.MODE_ON else SwitchAsk.MODE_OFF })
                    }
                    Notice("Kuryer rejimi yoqilganda barça restoranlarni platforma kartasiga ötkażiş tavsiya etiladi.", Tone.INFO)
                }
            }
            item {
                AdminCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("Taksi zaxira", style = MaterialTheme.typography.titleMedium)
                            Text(
                                if (s.taxiBackup) "Yoqilgan: kuryer topilmasa, buyurtma taksiga ötadi" else "Öçirilgan: kuryer topilmasa, administratorga xabar boradi",
                                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Switch(checked = s.taxiBackup, enabled = !saving, onCheckedChange = { ask = if (it) SwitchAsk.TAXI_ON else SwitchAsk.TAXI_OFF })
                    }
                }
            }
            item { ShareCard(s, saving) { save(CourierSettingsPatch(sharePercent = it), "DS uluşi saqlandi: $it %.") } }
            item {
                AdminCard {
                    Text("Kuryerga taklif qaçon boradi", style = MaterialTheme.typography.titleMedium)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = s.offerAt == "ACCEPTED", enabled = !saving,
                            onClick = { if (s.offerAt != "ACCEPTED") save(CourierSettingsPatch(offerAt = "ACCEPTED"), "Taklif restoran qabul qilganda boradi.") },
                            label = { Text("Restoran qabul qilganda") },
                        )
                        FilterChip(
                            selected = s.offerAt == "READY", enabled = !saving,
                            onClick = { if (s.offerAt != "READY") save(CourierSettingsPatch(offerAt = "READY"), "Taklif «Tayyor» bosilganda boradi.") },
                            label = { Text("«Tayyor» bosilganda") },
                        )
                    }
                    Text(
                        "Qabul qilganda: kuryer oldinroq yöl oladi, lekin restoranda kutişi mumkin. «Tayyor»da: kutiş yöq, lekin taom biroz soviydi.",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            item { CashLimitCard(s, saving) { save(CourierSettingsPatch(defaultCashLimitSom = it), "Standart naqd limiti saqlandi: ${somText(it)}.") } }
            item {
                AdminCard {
                    Text("Platforma kartasi rejimi", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Kuryerlar işga tuşganda mijoz kartada tölav qilganda yetkaziş puli ham DSga tuşişi uçun barça faol restoranlar DS kartalariga ötkażiladi.",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    SecondaryButton("Barça restoranlarni ötkażiş", { ask = SwitchAsk.PLATFORM_CARDS }, Modifier.fillMaxWidth(), enabled = !saving)
                }
            }
        }
    }

    ask?.let { a ->
        val (title, text, confirm) = when (a) {
            SwitchAsk.MODE_ON -> Triple("Kuryer rejimini yoqasizmi?", "Tanlov saqlanadi. Kuryerga buyurtma yuboriş tayyor bölgaçgina işlay boşlaydi.", "Ha, yoqaman")
            SwitchAsk.MODE_OFF -> Triple("Kuryer rejimini öçirasizmi?", "Buyurtmalar taksi orqali yetkaziladi.", "Ha, öçiraman")
            SwitchAsk.TAXI_ON -> Triple("Taksi zaxirani yoqasizmi?", "Kuryer topilmasa, buyurtma taksi kompaniyasiga ötadi (taksi haqini DS tölaydi).", "Ha, yoqaman")
            SwitchAsk.TAXI_OFF -> Triple("Taksi zaxirani öçirasizmi?", "Kuryer topilmasa, buyurtma taksiga ötmaydi: administrator qölda hal qiladi.", "Ha, öçiraman")
            SwitchAsk.PLATFORM_CARDS -> Triple("Platforma kartasiga ötkażasizmi?", "Barça faol restoranlar (oçiq karta tölovi bölmasa) DS platforma kartalariga ötkażiladi.", "Ha, ötkażaman")
        }
        ConfirmDialog(
            title = title, message = text, confirmText = confirm, busy = saving, onDismiss = { ask = null },
            onConfirm = {
                ask = null
                when (a) {
                    SwitchAsk.MODE_ON -> save(CourierSettingsPatch(modeEnabled = true), "Kuryer rejimi yoqildi.")
                    SwitchAsk.MODE_OFF -> save(CourierSettingsPatch(modeEnabled = false), "Kuryer rejimi öçirildi.")
                    SwitchAsk.TAXI_ON -> save(CourierSettingsPatch(taxiBackup = true), "Taksi zaxira yoqildi.")
                    SwitchAsk.TAXI_OFF -> save(CourierSettingsPatch(taxiBackup = false), "Taksi zaxira öçirildi.")
                    SwitchAsk.PLATFORM_CARDS -> {
                        saving = true
                        scope.launch {
                            val res = unwrapCourier(app.repository.switchAllRestaurantsToPlatformCards(), onMessage)
                            saving = false
                            if (res != null) {
                                val msg = "${res.switched.size} ta restoran ötkażildi, ${res.alreadyOn} tasi tayyor edi" +
                                    if (res.skipped.isNotEmpty()) ", ${res.skipped.size} tasida oçiq tölov bor." else "."
                                onMessage(msg)
                            }
                        }
                    }
                }
            },
        )
    }
}

/** DS share of each courier price, with two worked examples (rounded to the nearest 1 000 like the server). */
@Composable
private fun ShareCard(s: CourierSettingsDto, saving: Boolean, onSave: (Int) -> Unit) {
    var text by remember(s.sharePercent) { mutableStateOf(s.sharePercent.toString()) }
    val value = text.trim().toIntOrNull()
    val error = if (value == null || value !in 0..SHARE_PERCENT_MAX) "0 dan $SHARE_PERCENT_MAX gaça butun son" else null
    AdminCard {
        Text("DS uluşi", style = MaterialTheme.typography.titleMedium)
        FormField(text, { if (it.length <= 3) text = it }, "Foiz", keyboardType = KeyboardType.Number, error = error, hint = "Har yetkaziş narxidan DS oladigan qism, 1 000 sömgaça yaxlitlanadi.")
        if (value != null && error == null) {
            listOf(8_000L, 12_000L).forEach { price ->
                val share = dsShareSom(price, value)
                Text(
                    "${somText(price)}: DS ${somText(share)}, kuryerga ${somText(price - share)}",
                    style = MaterialTheme.typography.bodyMedium.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        SecondaryButton("Saqlaş", { value?.let(onSave) }, Modifier.fillMaxWidth(), enabled = !saving && error == null && value != s.sharePercent)
    }
}

@Composable
private fun CashLimitCard(s: CourierSettingsDto, saving: Boolean, onSave: (Long) -> Unit) {
    var text by remember(s.defaultCashLimitSom) { mutableStateOf(s.defaultCashLimitSom.toString()) }
    val value = parseSom(text)
    val error = if (value == null || value < 0 || value > CASH_LIMIT_MAX_SOM) "0 dan ${somText(CASH_LIMIT_MAX_SOM)} gaça" else null
    AdminCard {
        Text("Standart naqd limiti", style = MaterialTheme.typography.titleMedium)
        FormField(
            text, { if (it.length <= 12) text = it }, "Söm", keyboardType = KeyboardType.Number, error = error,
            hint = "Alohida limit yozilmagan kuryerlarga. Qölidagi naqd pul şundan oşsa, yangi naqd buyurtma olmaydi.",
        )
        SecondaryButton("Saqlaş", { value?.let(onSave) }, Modifier.fillMaxWidth(), enabled = !saving && error == null && value != s.defaultCashLimitSom)
    }
}
