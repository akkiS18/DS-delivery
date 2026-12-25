package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.ExperimentalMaterial3Api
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
import com.dsdelivery.admin.data.KmTariffDto
import com.dsdelivery.admin.data.KmTariffPatch
import com.dsdelivery.admin.data.RestaurantPointDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.launch

/** What is waiting for a "yes": the change, and how it is asked and reported. */
private class TariffAsk(val patch: KmTariffPatch, val title: String, val message: String, val confirm: String, val done: String)

/** Yana > Kuryerlar > Narxlar: the delivery price by kilometres, one for the couriers and the taxi (src/modules/courier/km-tariff.ts). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun KmTariffSection(points: List<RestaurantPointDto>?, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var tariff by remember { mutableStateOf<KmTariffDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    var saving by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<TariffAsk?>(null) }
    val placed = remember(points) { points.orEmpty().filter { it.lat != null } }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.kmTariff()) {
                is ApiResult.Ok -> { tariff = r.data.tariff; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }
    LaunchedEffect(Unit) { load() }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch { try { load(force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing, modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            val t = tariff
            if (t == null) item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            else {
                item(contentType = "toggle") {
                    AdminCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("Km böyiça narx", style = MaterialTheme.typography.titleMedium)
                                Text(
                                    if (t.enabled) "Yoqilgan: kuryer va taksi uçun bir xil" else "Öçirilgan: narx mijozga körsatilmaydi",
                                    style = MaterialTheme.typography.bodyMedium, color = if (t.enabled) OkColor else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Switch(checked = t.enabled, enabled = !saving, onCheckedChange = { on ->
                                ask = if (on) TariffAsk(
                                    KmTariffPatch(enabled = true), "Km böyiça narxni yoqasizmi?",
                                    "Keyingi buyurtmalardan boşlab mijoz yetkaziş narxini oldindan köradi, taksi operatoriga ham şu narx boradi.", "Ha, yoqaman", "Km böyiça narx yoqildi.",
                                ) else TariffAsk(
                                    KmTariffPatch(enabled = false), "Km böyiça narxni öçirasizmi?",
                                    "Mijoz va taksi operatori yetkaziş narxini körmaydi. Berilgan buyurtmalarning narxi özgarmaydi.", "Ha, öçiraman", "Km böyiça narx öçirildi.",
                                )
                            })
                        }
                    }
                }
                item(contentType = "surge") { SurgeCard(t, onMessage) }
                item(contentType = "rates") { RatesCard(t, saving) { ask = it } }
                item(contentType = "radius") { RadiusCard(t, saving) { ask = it } }
                item(contentType = "quote") { QuoteCheckCard(placed, onMessage) }
            }
        }
    }

    ask?.let { a ->
        ConfirmDialog(
            title = a.title, message = a.message, confirmText = a.confirm, busy = saving, onDismiss = { ask = null },
            onConfirm = {
                if (!saving) {
                    saving = true
                    scope.launch {
                        val res = unwrapCourier(app.repository.setKmTariff(a.patch), onMessage)
                        saving = false
                        ask = null
                        if (res != null) { tariff = res.tariff; onMessage(a.done) } else load(force = true)
                    }
                }
            },
        )
    }
}

private fun amountError(value: Long?, range: LongRange): String? = if (value == null || value !in range) "${somText(range.first)} dan ${somText(range.last)} gaça" else null

@Composable
private fun RatesCard(t: KmTariffDto, saving: Boolean, onAsk: (TariffAsk) -> Unit) {
    var inside by remember(t.insideSom) { mutableStateOf(t.insideSom.toString()) }
    var outside by remember(t.outsideSom) { mutableStateOf(t.outsideSom.toString()) }
    var min by remember(t.minSom) { mutableStateOf(t.minSom.toString()) }
    val i = parseSom(inside)
    val o = parseSom(outside)
    val m = parseSom(min)
    val iErr = amountError(i, KM_RATE_RANGE)
    val oErr = amountError(o, KM_RATE_RANGE)
    val mErr = amountError(m, KM_MIN_RANGE)
    val good = i != null && o != null && m != null && iErr == null && oErr == null && mErr == null
    AdminCard {
        Text("1 km narxi", style = MaterialTheme.typography.titleMedium)
        Text(
            "Mijoz markaz içida bölsa bitta narx, taşqarida bölsa boşqasi. Butun yöl şu narxda hisoblanadi.",
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        FormField(inside, { if (it.length <= 9) inside = it }, "Markaz içida, söm", keyboardType = KeyboardType.Number, error = iErr)
        FormField(outside, { if (it.length <= 9) outside = it }, "Markazdan taşqarida, söm", keyboardType = KeyboardType.Number, error = oErr)
        FormField(min, { if (it.length <= 9) min = it }, "Eng kam narx, söm", keyboardType = KeyboardType.Number, error = mErr)
        if (i != null && o != null && m != null && good) {
            listOf(2_000, 4_000, 8_000).forEach { road ->
                Text(
                    "${road / 1000} km: içkarida ${somText(kmFareSom(road, i, m))}, taşqarida ${somText(kmFareSom(road, o, m))}",
                    style = MaterialTheme.typography.bodyMedium.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        PrimaryButton(
            "Saqlaş", enabled = !saving && good && (i != t.insideSom || o != t.outsideSom || m != t.minSom), modifier = Modifier.fillMaxWidth(),
            onClick = {
                if (i != null && o != null && m != null) onAsk(
                    TariffAsk(
                        KmTariffPatch(insideSom = i, outsideSom = o, minSom = m), "Yangi narx saqlansinmi?",
                        "Markaz içida ${somText(i)}, taşqarida ${somText(o)} har km uçun, eng kami ${somText(m)}. Keyingi buyurtmalardan işlaydi.", "Ha, saqlayman", "Narx saqlandi.",
                    ),
                )
            },
        )
    }
}

@Composable
private fun RadiusCard(t: KmTariffDto, saving: Boolean, onAsk: (TariffAsk) -> Unit) {
    var km by remember(t.courierMaxM) { mutableStateOf(if (t.courierMaxM == 0) "" else kmFieldText(t.courierMaxM)) }
    val metres = parseKm(km)
    AdminCard {
        Text("Kuryer qançagaça boradi", style = MaterialTheme.typography.titleMedium)
        FormField(
            km, { if (it.length <= 5) km = it }, "Eng uzoq yöl, km", keyboardType = KeyboardType.Decimal,
            error = if (metres == null) "0,5 dan 100 gaça son" else null, hint = "Bundan uzoq manzilga taksi taklif qilinadi. Böş bölsa çegara yöq.",
        )
        SecondaryButton(
            "Saqlaş",
            {
                if (metres != null) onAsk(
                    TariffAsk(
                        KmTariffPatch(courierMaxM = metres), "Çegara özgartirilsinmi?",
                        if (metres == 0) "Kuryer istalgan masofaga boradi." else "${kmFieldText(metres)} km dan uzoq manzilga DS kuryeri taklif qilinmaydi, taksi boradi.", "Ha, saqlayman", "Çegara saqlandi.",
                    ),
                )
            },
            Modifier.fillMaxWidth(), enabled = !saving && metres != null && metres != t.courierMaxM,
        )
    }
}
