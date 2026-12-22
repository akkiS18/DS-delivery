package com.dsdelivery.admin.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.PayoutDetailDto
import com.dsdelivery.admin.data.PayoutRestaurantDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DateRangeBar
import com.dsdelivery.admin.ui.kit.DateSelection
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.parseDateSelection
import com.dsdelivery.admin.ui.kit.tashkentToday
import kotlinx.coroutines.launch

// Payouts to restaurants whose customers pay onto the platform's cards: collected - commission - refunds. DS never moves money; the administrator
// transfers it in the bank by hand and marks it here.

private enum class HistoryFilter(val label: String) { ALL("Hammasi"), WAITING("Kutyapti"), PAID("Ötkazilgan") }

private fun defaultPayoutRange(): DateSelection.Range {
    val t = tashkentToday()
    return DateSelection.Range(t.minusDays((PAYOUT_DAYS - 1).toLong()), t)
}

/** "Ötkazmalar tarixi": every day of a chosen date range, who got how much and what still waits. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PayoutHistory(onOpen: (DayPayout) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    val defaultRange = remember { defaultPayoutRange() }
    var rangeRaw by rememberSaveable { mutableStateOf(defaultRange.serialize()) }
    val selection = remember(rangeRaw) {
        val parsed = parseDateSelection(rangeRaw, defaultRange)
        if (parsed is DateSelection.Range) parsed else defaultRange
    }
    var data by remember { mutableStateOf(if (selection == defaultRange) app.cache.payouts else null) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf(HistoryFilter.ALL) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.payoutsRange(selection.from.toString(), selection.to.toString())) {
                is ApiResult.Ok -> {
                    data = r.data
                    if (selection == defaultRange) app.cache.payouts = r.data
                    offline = false
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(rangeRaw, intervalMs = 30_000) { load(force = true) }

    val waiting = remember(data) { unpaidDays(data).size }
    val days = remember(data, filter) {
        data?.days.orEmpty().map { d ->
            d.date to d.restaurants.filter { r ->
                when (filter) {
                    HistoryFilter.ALL -> true
                    HistoryFilter.WAITING -> r.paid == null && r.payableSom > 0
                    HistoryFilter.PAID -> r.paid != null
                }
            }
        }.filter { it.second.isNotEmpty() }
    }

    Column(Modifier.fillMaxSize()) {
        DateRangeBar(
            selection = selection,
            onSelect = { picked ->
                if (picked is DateSelection.Range) rangeRaw = picked.serialize()
            },
            modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp),
            allowAll = false,
        )
        PullRefresh(
            onRefresh = {
                if (!refreshing) {
                    refreshing = true
                    scope.launch { try { load(force = true) } finally { refreshing = false } }
                }
            },
            refreshing = refreshing,
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT) }
                val d = data
                if (d == null) {
                    item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
                    return@LazyColumn
                }
                item(contentType = "filter") {
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        HistoryFilter.values().forEach { f ->
                            val count = if (f == HistoryFilter.WAITING && waiting > 0) " · $waiting" else ""
                            FilterChip(selected = filter == f, onClick = { filter = f }, label = { Text(f.label + count, style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(vertical = 8.dp)) })
                        }
                    }
                }
                if (d.inProgress.isNotEmpty() && filter != HistoryFilter.PAID) item(contentType = "in_progress") {
                    AdminCard {
                        Text("Hali yölda, hisobga kirmagan", style = MaterialTheme.typography.titleSmall)
                        d.inProgress.forEach { GreyNote("${it.name} · ${it.orders} ta buyurtma · ${somText(it.amountSom)}") }
                    }
                }
                if (days.isEmpty()) item(contentType = "empty") {
                    EmptyState(
                        title = if (filter == HistoryFilter.WAITING) "Kutayotgan ötkazma yöq" else "Tanlangan davrda ötkazma yöq", icon = Icons.Filled.CheckCircle,
                        hint = "Bu yerda faqat platforma kartasiga tölangan va yetkazilgan buyurtmalar körinadi.",
                    )
                }
                days.forEach { (date, rows) ->
                    item(key = "hdr-$date", contentType = "day_header") {
                        SectionHeader(dayTitle(date), action = {
                            Text(somText(rows.sumOf { it.payableSom }), style = MaterialTheme.typography.titleSmall.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        })
                    }
                    item(key = "day-$date", contentType = "day") {
                        GroupBlock(rows) { r ->
                            GroupRow(r.name, "${r.orders} ta buyurtma", onClick = { onOpen(DayPayout(date, r)) }) {
                                AmountText(r.payableSom, MaterialTheme.typography.titleSmall)
                                PaidChip(r)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PaidChip(r: PayoutRestaurantDto) = when {
    r.paid == null && r.payableSom > 0 -> StatusChip("Kutyapti", Tone.WARN)
    r.paid == null -> StatusChip("Ötkazma yöq", Tone.NEUTRAL)
    r.paid.amountSom == r.payableSom -> StatusChip("Ötkazildi ${stampOf(r.paid.at)}", Tone.OK)
    else -> StatusChip("Summa özgargan", Tone.WARN)
}

/** One restaurant, one day: how much, to which card, how the amount came about, and the orders behind it. */
@Composable
internal fun PayoutDayScreen(date: String, restaurantId: String, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    var detail by remember { mutableStateOf<PayoutDetailDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var empty by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<MoneyAsk?>(null) }
    var unmarking by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    val scope = rememberCoroutineScope()

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.payoutDay(date, restaurantId)) {
                is ApiResult.Ok -> { detail = r.data; offline = false; empty = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> if (r.code == 404) { detail = null; empty = true; offline = false } else offline = true
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(date, restaurantId, intervalMs = 30_000) { load() }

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
            val d = detail
            if (offline && d != null) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT) }
            if (d == null) {
                item(contentType = "placeholder") {
                    if (empty) EmptyState(title = "Bu kun uçun yozuv yöq") else ListPlaceholder(offline) { scope.launch { load(force = true) } }
                }
                return@LazyColumn
            }
            item(contentType = "summary") {
                val paid = d.paid
                AdminCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(dayTitle(date), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                        if (paid != null) StatusChip("Ötkazildi ${stampOf(paid.at)}", Tone.OK)
                        else if (d.payableSom > 0) StatusChip("Ötkazilmagan", Tone.WARN)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AmountText(d.payableSom, MaterialTheme.typography.displaySmall, Modifier.weight(1f), color = if (d.payableSom < 0) UrgentColor else MaterialTheme.colorScheme.onSurface)
                        if (d.payableSom > 0) CopySomAction(d.payableSom, onMessage)
                    }
                    PayoutCardLine(d.payoutCard, live = !offline, canChange = true, onAttach = { ask = MoneyAsk.PayoutCard(restaurantId, d.name, d.payoutCard) }, onMessage = onMessage)
                    if (d.payoutCard == null) cardsText(d.cardsLast4.orEmpty())?.let { GreyNote("Restoranning öz kartasi: ${it.removePrefix("karta ")}") }
                    if (paid == null) {
                        if (d.payableSom > 0) {
                            PrimaryButton("Ötkazdim", { ask = MoneyAsk.Pay(restaurantId, date, d.name, d.payableSom, payCards(d.payoutCard, d.cardsLast4)) }, enabled = !offline)
                            GreyNote("Avval bank ilovasida ötkazing, keyin şu tugmani bosing. Ilova özi pul ötkazmaydi.")
                        } else GreyNote("Bu kun uçun ötkaziladigan summa yöq.")
                    } else {
                        if (paid.amountSom != d.payableSom) {
                            Notice("${somText(paid.amountSom)} ötkazilgan, hozir hisob ${somText(d.payableSom)}: ${paidDifference(paid.amountSom, d.payableSom)}.", Tone.WARN)
                        }
                        SecondaryButton("Belgini bekor qiliş", { unmarking = true }, enabled = !busy && !offline)
                    }
                }
            }
            item(contentType = "header") { SectionHeader("Summa qanday çiqdi") }
            item(contentType = "sum") {
                AdminCard {
                    SumLine("Mijozlar töladi", somText(d.collectedSom))
                    SumLine("DS uluşi (${d.orders.size} ta buyurtma)", "− ${somText(d.commissionSom)}")
                    SumLine("Qaytarişlar", if (d.refundsSom > 0) "− ${somText(d.refundsSom)}" else somText(0))
                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                    SumLine("Restoranga", somText(d.payableSom), strong = true)
                }
            }
            item(contentType = "header") { SectionHeader("Buyurtmalar (${d.orders.size})") }
            if (d.orders.isEmpty()) item(contentType = "note") { GreyNote("Bu kuni yetkazilgan buyurtma yöq.") }
            else item(contentType = "orders") {
                GroupBlock(d.orders) { o ->
                    GroupRow("#${o.code}", clockOf(o.at) ?: "") {
                        AmountText(o.collectedSom - o.commissionSom, MaterialTheme.typography.titleSmall)
                        GreyNote("${somText(o.collectedSom).removeSuffix(" söm")} − ${somText(o.commissionSom).removeSuffix(" söm")}")
                        if (o.openTicket) StatusChip("oçiq murojaat", Tone.WARN)
                    }
                }
            }
            if (d.refunds.isNotEmpty()) {
                item(contentType = "header") { SectionHeader("Qaytarişlar") }
                item(contentType = "refunds") {
                    GroupBlock(d.refunds) { f -> GroupRow("Qaytariş #${f.number}", "#${f.orderCode} · ${stampOf(f.at)}") { AmountText(-f.amountSom, MaterialTheme.typography.titleSmall) } }
                }
            }
        }
    }

    MoneySheets(ask, onClose = { ask = null }, onChanged = { scope.launch { load(force = true) } }, onMessage = onMessage)
    if (unmarking) NoteDialog(
        title = "Belgini bekor qiliş",
        hint = "Nima uçun bekor qilinayotganini yozing (masalan: adaşib bosildi, pul hali ötkazilmagan).",
        busy = busy, onDismiss = { unmarking = false },
        onSubmit = { note ->
            busy = true
            scope.launch {
                val res = unwrap(app.repository.unmarkPaid(date, restaurantId, note), onMessage)
                busy = false
                unmarking = false
                if (res != null) onMessage("Belgi bekor qilindi.")
                load(force = true)
            }
        },
    )
}
