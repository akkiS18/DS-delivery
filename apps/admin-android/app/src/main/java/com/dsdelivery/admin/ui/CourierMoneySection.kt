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
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CourierMoneyResponse
import com.dsdelivery.admin.data.CourierMoneyRowDto
import com.dsdelivery.admin.data.CourierTaxiFallbackDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.launch

/**
 * DS Kuryer K5 (Yana > Kuryerlar > Pul):
 *  - courier balances (naqd ovqat puli, DS uluşi qarzi, kunlik tölanadigan summa),
 *  - "Naqd qabul qildim" (cash handover),
 *  - "Tölandi" (end-of-day bank payout confirmation),
 *  - DS-paid taxi fallback expenses.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CourierMoneySection(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var overview by remember { mutableStateOf(app.cache.courierMoney) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    var saving by remember { mutableStateOf(false) }
    var handoverFor by remember { mutableStateOf<CourierMoneyRowDto?>(null) }
    var payoutFor by remember { mutableStateOf<CourierMoneyRowDto?>(null) }
    var settleFor by remember { mutableStateOf<CourierTaxiFallbackDto?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.courierMoney()) {
                is ApiResult.Ok -> { overview = r.data; app.cache.courierMoney = r.data; offline = false }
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
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            val data = overview
            if (data == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
                return@LazyColumn
            }

            item(contentType = "totals") {
                AdminCard {
                    Text("Umumiy hisob", style = MaterialTheme.typography.titleMedium)
                    MoneyLine("Kuryerlar qarzi (naqd)", data.totals.cashHeldTotalSom)
                    if (data.totals.cashFoodHeldSom > 0L) {
                        MoneyLine("Şundan eski ovqat puli", data.totals.cashFoodHeldSom)
                    }
                    MoneyLine("DS uluşi qarzi", data.totals.dsShareDebtSom)
                    MoneyLine("Kun oxirida kuryerlarga tölanadi", data.totals.netPayoutDueSom)
                    if (data.totals.taxiFallbackUnsettledCount > 0) {
                        Text(
                            "Taksiga tölanmagan yöl haqi: ${data.totals.taxiFallbackUnsettledCount} ta, ${somText(data.taxiFallbacks.filter { it.actualTaxiSom == null }.sumOf { it.customerPaidFeeSom })}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                    } else if (data.totals.taxiFallbackTotalLossSom != 0L) {
                        MoneyLine("Taksidan DS farqi", data.totals.taxiFallbackTotalLossSom)
                    }
                }
            }

            if (data.couriers.isEmpty()) {
                item(contentType = "empty") { EmptyState("Hisob-kitob uçun kuryer yöq", hint = "Kuryerlar buyurtma yetkazgandan keyin balanslari şu yerda körinadi.") }
            } else {
                items(data.couriers, key = { it.id }, contentType = { "courier_money" }) { row ->
                    val b = row.balance
                    AdminCard {
                        Text(row.name, style = MaterialTheme.typography.titleMedium)
                        MoneyLine("Bugun topgani", b.earnedTodaySom)
                        MoneyLine("DS uluşi qarzi", b.dsShareDebtSom)
                        if (b.cashFoodHeldSom > 0L) {
                            MoneyLine("Eski ovqat puli", b.cashFoodHeldSom)
                        }
                        MoneyLine("Kuryerga ötkaziş kerak", b.netPayoutDueSom)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (b.cashHeldTotalSom > 0) {
                                PrimaryButton("Qarzni qabul qildim", onClick = { handoverFor = row }, modifier = Modifier, enabled = !saving)
                            }
                            if (b.netPayoutDueSom > 0) {
                                SecondaryButton("Tölandi", onClick = { payoutFor = row }, modifier = Modifier, enabled = !saving)
                            }
                        }
                    }
                }
            }

            if (data.taxiFallbacks.isNotEmpty()) {
                item(contentType = "header") {
                    Text("Taksiga tölanadigan yöl haqi", style = MaterialTheme.typography.titleMedium)
                }
                items(data.taxiFallbacks, key = { it.id }, contentType = { "fallback" }) { fb ->
                    AdminCard {
                        Text("#${fb.orderCode} • ${fb.restaurantName}", style = MaterialTheme.typography.titleSmall)
                        MoneyLine("Mijoz kartada töladi", fb.customerPaidFeeSom)
                        if (fb.actualTaxiSom != null) {
                            MoneyLine("Taksiga tölandi", fb.actualTaxiSom)
                            fb.dsLossSom?.let { MoneyLine("DS farqi", it) }
                        } else {
                            SecondaryButton("Taksi summasini kiritiş", onClick = { settleFor = fb }, enabled = !saving)
                        }
                    }
                }
            }
        }
    }

    handoverFor?.let { row ->
        HandoverDialog(
            row = row,
            busy = saving,
            onDismiss = { handoverFor = null },
            onConfirm = { amount, note ->
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.courierHandover(row.id, amount, note), onMessage)
                    saving = false
                    if (res != null) {
                        handoverFor = null
                        onMessage("${res.courierName}: ${somText(res.amountSom)} qabul qilindi.")
                        load(force = true)
                    }
                }
            },
        )
    }

    payoutFor?.let { row ->
        val expected = row.balance.netPayoutDueSom
        ConfirmDialog(
            title = "${row.name} — ${somText(expected)} tölandimi?",
            message = "Bank ilovasidan ${somText(expected)} ötkazganingizdan keyin tasdiqlang. Qoldiq qarzi şundan uşlab qolinadi.",
            confirmText = "Ha, tölandi",
            busy = saving,
            onDismiss = { payoutFor = null },
            onConfirm = {
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.courierPayout(row.id, expected, null), onMessage)
                    saving = false
                    payoutFor = null
                    if (res != null) {
                        onMessage("${res.courierName}: ${somText(res.payoutSom)} tölandi deb belgilandi.")
                    }
                    load(force = true)
                }
            },
        )
    }

    settleFor?.let { fb ->
        SettleFallbackDialog(
            fb = fb,
            busy = saving,
            onDismiss = { settleFor = null },
            onConfirm = { actual, note ->
                saving = true
                scope.launch {
                    val res = unwrapCourier(app.repository.settleTaxiFallback(fb.id, actual, note), onMessage)
                    saving = false
                    if (res != null) {
                        settleFor = null
                        onMessage("#${fb.orderCode}: taksi xarajati saqlandi.")
                        load(force = true)
                    }
                }
            },
        )
    }
}

@Composable
private fun MoneyLine(label: String, amountSom: Long) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(somText(amountSom), style = MaterialTheme.typography.bodyMedium.merge(AmountStyle))
    }
}

@Composable
private fun HandoverDialog(
    row: CourierMoneyRowDto,
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (Long, String?) -> Unit,
) {
    val maxSom = row.balance.cashHeldTotalSom
    var amountText by remember(row.id) { mutableStateOf(maxSom.toString()) }
    var noteText by remember(row.id) { mutableStateOf("") }
    val amount = parseSom(amountText)
    val error = if (amount == null || amount <= 0 || amount > maxSom) "1 dan ${somText(maxSom)} gaça" else null
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("${row.name}: DS uluşini qabul qiliş") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Topşirilişi kerak qarz: ${somText(maxSom)}", style = MaterialTheme.typography.bodyMedium)
                FormField(amountText, { if (it.length <= 12) amountText = it }, "Söm", keyboardType = KeyboardType.Number, error = error)
                FormField(noteText, { if (it.length <= 200) noteText = it }, "Izoh (ixtiyoriy)")
            }
        },
        confirmButton = {
            PrimaryButton("Qabul qildim", enabled = !busy && error == null, onClick = { amount?.let { onConfirm(it, noteText) } })
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Bekor qiliş") }
        },
    )
}

@Composable
private fun SettleFallbackDialog(
    fb: CourierTaxiFallbackDto,
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (Long, String?) -> Unit,
) {
    var amountText by remember(fb.id) { mutableStateOf(fb.customerPaidFeeSom.toString()) }
    var noteText by remember(fb.id) { mutableStateOf("") }
    val amount = parseSom(amountText)
    val error = if (amount == null || amount < 0 || amount > 1_000_000L) "0 dan ${somText(1_000_000L)} gaça" else null
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("#${fb.orderCode}: taksiga tölangan summa") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Mijoz kartada töladi: ${somText(fb.customerPaidFeeSom)}", style = MaterialTheme.typography.bodyMedium)
                FormField(amountText, { if (it.length <= 10) amountText = it }, "Söm", keyboardType = KeyboardType.Number, error = error)
                FormField(noteText, { if (it.length <= 200) noteText = it }, "Izoh (ixtiyoriy)")
            }
        },
        confirmButton = {
            PrimaryButton("Saqlaş", enabled = !busy && error == null, onClick = { amount?.let { onConfirm(it, noteText) } })
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Bekor qiliş") }
        },
    )
}
