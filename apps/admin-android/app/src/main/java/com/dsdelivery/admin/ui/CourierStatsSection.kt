package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CourierRowDto
import com.dsdelivery.admin.data.CourierStrikesResponse
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ErrorState
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.MetricTile
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.launch

/**
 * K8: Yana > Kuryerlar > Statistika. Delivery times per zone pair and transport (medians of finished deliveries) and the numbers per courier:
 * the base for showing customers a real delivery time later. Only deliveries whose route summary is computed are counted.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CourierStatsSection(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var days by remember { mutableIntStateOf(30) }
    var data by remember { mutableStateOf(app.cache.courierStats(30)) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var switching by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }

    suspend fun load(forDays: Int = days, force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.courierStats(forDays)) {
                is ApiResult.Ok -> {
                    app.cache.putCourierStats(forDays, r.data)
                    if (days == forDays) {
                        data = r.data
                        offline = false
                    }
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> { offline = true; onMessage(courierFailText(r)) }
                else -> offline = true
            }
        }
    }
    LifecyclePollEffect(days, intervalMs = 60_000) {
        val cached = app.cache.courierStats(days)
        if (cached != null) data = cached else switching = true
        try { load(forDays = days, force = true) } finally { switching = false }
    }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch { try { load(days, force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
            item(contentType = "filters") {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(7, 30, 90).forEach { d ->
                        FilterChip(selected = days == d, onClick = { days = d }, label = { Text("$d kun") })
                    }
                }
            }
            if (switching && data != null) {
                item(contentType = "progress") { LinearProgressIndicator(Modifier.fillMaxWidth()) }
            }
            val s = data
            if (s == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(days, force = true) } } }
            } else if (s.deliveries == 0) {
                item(contentType = "empty") {
                    EmptyState(
                        "Hali statistika yöq",
                        hint = "Har bir yetkaziş yopilgandan 2 daqiqa keyin uning yöli va vaqti şu yerga qöşiladi.",
                    )
                }
            } else {
                item(contentType = "metric") { MetricTile("Yetkazişlar ($days kun)", s.deliveries.toString()) }
                if (s.groups.isNotEmpty()) item(contentType = "header") { SectionHeader("Yönalişlar böyiça (median)") }
                items(s.groups, key = { "g_${it.fromZoneId}_${it.toZoneId}_${it.transport}" }, contentType = { "route_group" }) { g ->
                    AdminCard {
                        Text(
                            "${s.zones[g.fromZoneId] ?: "?"} → ${s.zones[g.toZoneId] ?: "?"}",
                            style = MaterialTheme.typography.titleMedium,
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusChip(transportLabel(g.transport), Tone.INFO)
                            StatusChip("${g.deliveries} ta", Tone.NEUTRAL)
                        }
                        Text(
                            listOfNotNull(
                                g.medianToRestaurantMin?.let { "Restoranga ${it.toInt()} daq" },
                                g.medianToCustomerMin?.let { "mijozga ${it.toInt()} daq" },
                                distanceText(g.medianDistanceM?.toInt()),
                                g.medianSpeedKmh?.let { "${it.toInt()} km/soat" },
                            ).joinToString(" • "),
                            style = MaterialTheme.typography.bodyMedium.merge(AmountStyle),
                        )
                    }
                }
                if (s.couriers.isNotEmpty()) item(contentType = "header") { SectionHeader("Kuryerlar") }
                items(s.couriers, key = { "c_${it.courierId}" }, contentType = { "courier_stat" }) { c ->
                    AdminCard {
                        Text(c.name, style = MaterialTheme.typography.titleMedium)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            StatusChip("${c.deliveries} ta yetkaziş", Tone.NEUTRAL)
                            if (c.lost > 0) StatusChip("${c.lost} ta yöqolgan", Tone.URGENT)
                            if (c.disputes > 0) StatusChip("${c.disputes} ta «olmadim»", Tone.URGENT)
                            if (c.suspicious > 0) StatusChip("${c.suspicious} ta şubhali", Tone.WARN)
                            if (c.noShow > 0) StatusChip("${c.noShow} ta mijoz olmadi", Tone.NEUTRAL)
                        }
                        val line = listOfNotNull(
                            c.medianToCustomerMin?.let { "Mijozga odatda ${it.toInt()} daq" },
                            c.medianSpeedKmh?.let { "${it.toInt()} km/soat" },
                        ).joinToString(" • ")
                        if (line.isNotEmpty()) Text(line, style = MaterialTheme.typography.bodyMedium.merge(AmountStyle))
                    }
                }
            }
        }
    }
}

/** K8: the courier's warnings: list, write one by hand, revoke a wrong one, lift a block. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun CourierStrikesDialog(courier: CourierRowDto, onMessage: (String) -> Unit, onDismiss: () -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<CourierStrikesResponse?>(null) }
    var loadFailed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var kind by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf("") }
    var confirmAdd by remember { mutableStateOf(false) }
    var revokeId by remember { mutableStateOf<String?>(null) }
    var confirmUnblock by remember { mutableStateOf(false) }

    suspend fun load() {
        loadFailed = false
        when (val r = app.repository.courierStrikes(courier.id)) {
            is ApiResult.Ok -> data = r.data
            is ApiResult.Unauthorized -> app.watcher.signOutLocally()
            else -> {
                loadFailed = true
                unwrapCourier(r, onMessage)
            }
        }
    }
    LaunchedEffect(courier.id) { load() }

    val noteError = if (note.length > 300) "300 belgidan oşmasin" else null

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("${courier.name} • Ogohlantirişlar") },
        text = {
            Column(Modifier.heightIn(max = 560.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                val d = data
                if (d == null) {
                    if (loadFailed) ErrorState { scope.launch { load() } }
                    else Text("Yuklanmoqda…", style = MaterialTheme.typography.bodyMedium)
                } else {
                    Text(
                        "Oxirgi 30 kunda: ${d.activeStrikes} ta. 1 ta — ogohlantiriş, 2 ta — 24 soat blok, 3 ta — admin oçgunça blok.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    blockText(d.blockedUntil)?.let { Notice(it, Tone.URGENT) }
                    if (d.blocked) SecondaryButton("Blokni oçiş", { confirmUnblock = true }, enabled = !busy)
                    if (d.strikes.isEmpty()) Text("Ogohlantiriş yöq.", style = MaterialTheme.typography.bodyMedium)
                    d.strikes.forEach { st ->
                        HorizontalDivider()
                        Text(strikeKindLabel(st.kind), style = MaterialTheme.typography.titleSmall)
                        Text(
                            listOfNotNull(stampOf(st.createdAt), st.orderCode?.let { "#$it" }, st.note).joinToString(" • "),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        when {
                            st.revokedAt != null -> StatusChip("Bekor qilingan", Tone.NEUTRAL)
                            st.active -> SecondaryButton("Bekor qiliş (xato yozilgan)", { revokeId = st.id }, enabled = !busy)
                            else -> StatusChip("30 kundan eski", Tone.NEUTRAL)
                        }
                    }
                    HorizontalDivider()
                    Text("Yangi ogohlantiriş", style = MaterialTheme.typography.titleSmall)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        MANUAL_STRIKE_KINDS.forEach { (code, label) ->
                            FilterChip(selected = kind == code, onClick = { kind = code }, label = { Text(label) })
                        }
                    }
                    FormField(note, { note = it }, "Izoh", error = noteError, singleLine = false, hint = "Nima bölgani, qaysi buyurtma.")
                    PrimaryButton("Ogohlantiriş yoziş", { confirmAdd = true }, enabled = kind != null && noteError == null && !busy, loading = busy)
                }
            }
        },
        confirmButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Yopiş") } },
    )

    if (confirmAdd) {
        val next = (data?.activeStrikes ?: 0) + 1
        ConfirmDialog(
            title = "Ogohlantiriş yozilsinmi?",
            message = "${courier.name}: ${strikeKindLabel(kind ?: "")}. Bu ${next}-ogohlantiriş" + when {
                next >= 3 -> " — kuryer admin oçgunça bloklanadi."
                next == 2 -> " — kuryer 24 soatga bloklanadi."
                else -> "."
            },
            confirmText = "Ha, yozaman",
            danger = next >= 2,
            busy = busy,
            onDismiss = { confirmAdd = false },
            onConfirm = {
                val k = kind ?: return@ConfirmDialog
                busy = true
                scope.launch {
                    val res = unwrapCourier(app.repository.addCourierStrike(courier.id, k, note), onMessage)
                    busy = false
                    confirmAdd = false
                    if (res != null) {
                        kind = null
                        note = ""
                        onMessage(if (res.created) "${courier.name}: ogohlantiriş yozildi (${res.activeStrikes} ta)." else "Bu ogohlantiriş allaqaçon bor.")
                    }
                    load()
                }
            },
        )
    }

    revokeId?.let { id ->
        ConfirmDialog(
            title = "Ogohlantiriş bekor qilinsinmi?",
            message = "Hisobdan olib taşlanadi. Blok özi oçilmaydi: kerak bölsa «Blokni oçiş»ni alohida bosing.",
            confirmText = "Ha, bekor qilaman",
            busy = busy,
            onDismiss = { revokeId = null },
            onConfirm = {
                busy = true
                scope.launch {
                    val res = unwrapCourier(app.repository.revokeCourierStrike(id), onMessage)
                    busy = false
                    revokeId = null
                    if (res != null) onMessage("Ogohlantiriş bekor qilindi.")
                    load()
                }
            },
        )
    }

    if (confirmUnblock) {
        ConfirmDialog(
            title = "Blok oçilsinmi?",
            message = "${courier.name} yana «Işdaman»ni yoqib, buyurtma ola biladi. Ogohlantirişlar hisobda qoladi.",
            confirmText = "Ha, oçaman",
            busy = busy,
            onDismiss = { confirmUnblock = false },
            onConfirm = {
                busy = true
                scope.launch {
                    val res = unwrapCourier(app.repository.unblockCourier(courier.id), onMessage)
                    busy = false
                    confirmUnblock = false
                    if (res != null) onMessage("${courier.name}: blok oçildi.")
                    load()
                }
            },
        )
    }
}
