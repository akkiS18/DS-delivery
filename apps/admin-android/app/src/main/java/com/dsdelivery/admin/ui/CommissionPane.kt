package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.launch

/**
 * Weekly commission (week = Monday 00:00 to Monday 00:00, Tashkent) of orders whose money stayed with the restaurant. "Pul keldi" only RECORDS that
 * the money was seen; it moves nothing. The amount on screen is sent along: if it changed meanwhile, the server records nothing.
 */
@Composable
internal fun CommissionPane(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf(app.cache.commission) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<MoneyAsk?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.commission()) {
                is ApiResult.Ok -> { rows = r.data.statements; app.cache.commission = r.data.statements; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(intervalMs = 60_000) { load() }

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
            val list = rows
            if (list == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
                return@LazyColumn
            }
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — hisob eskirgan bölişi mumkin", Tone.URGENT) }
            item(contentType = "total") {
                AdminCard {
                    Text("Sizga berişlari kerak", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    AmountText(list.sumOf { it.due.amountSom }, MaterialTheme.typography.displaySmall, color = OkColor)
                    GreyNote("Pul restoranning özida qolgan buyurtmalar uçun. Platforma kartasiga tuşgan puldan DS uluşi ötkazmada ayiriladi.")
                }
            }
            if (list.isEmpty()) item(contentType = "empty") {
                EmptyState(title = "Tölanmagan komissiya yöq", hint = "Hafta yopilgaç, restoranlar qarzi şu yerda körinadi.", icon = Icons.Filled.CheckCircle)
            }
            items(list.sortedByDescending { it.due.amountSom }, key = { it.restaurantId }, contentType = { "statement" }) { s ->
                val owes = s.due.count > 0
                AdminCard {
                    MoneyHead(
                        Icons.Filled.Storefront, if (owes) Tone.OK else Tone.NEUTRAL, s.name, if (owes) "${s.due.count} ta buyurtma" else "Şu hafta: ${somText(s.current.amountSom)}",
                        if (owes) s.due.amountSom else null, trailing = if (owes) null else ({ StatusChip("Qarzi yöq", Tone.OK) }),
                    )
                    if (owes) {
                        HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                        SumLine("Şu hafta (duşanbada qöşiladi)", somText(s.current.amountSom))
                    }
                    if (s.held.count > 0) Notice("${s.held.count} ta buyurtma (${somText(s.held.amountSom)}) kutib turibdi: oçiq murojaat bor", Tone.WARN)
                    if (owes) ActionRow {
                        PrimaryButton("Pul keldi", { ask = MoneyAsk.Settle(s) }, Modifier.weight(1f), enabled = !offline)
                        CallAction(s.phone, "Restoranga qönğiroq")
                    }
                }
            }
        }
    }

    MoneySheets(ask, onClose = { ask = null }, onChanged = { scope.launch { load(force = true) } }, onMessage = onMessage)
}
