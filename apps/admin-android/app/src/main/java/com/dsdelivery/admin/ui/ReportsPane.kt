package com.dsdelivery.admin.ui

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Download
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.AdminReportResponse
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DateRangeBar
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.defaultTodaySelection
import com.dsdelivery.admin.ui.kit.parseDateSelection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private enum class ReportChartMode(val label: String) {
    HOURS("Soatlar böyiça"),
    DAYS("Kunlar böyiça"),
}

/** DS Admin B4/B5: LinePOS-style period analytics, comparison badges, charts, top dishes, and Excel/CSV export. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReportsPane(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var rangeRaw by rememberSaveable { mutableStateOf(defaultTodaySelection().serialize()) }
    val selection = remember(rangeRaw) { parseDateSelection(rangeRaw) }
    var restaurantId by rememberSaveable { mutableStateOf<String?>(null) }
    var chartMode by rememberSaveable { mutableStateOf(ReportChartMode.HOURS) }
    var pickerOpen by remember { mutableStateOf(false) }

    var report by remember { mutableStateOf<AdminReportResponse?>(null) }
    var loading by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var exporting by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(false) }
    var loadSeq by remember { mutableIntStateOf(0) }
    var selectedBarDetail by remember { mutableStateOf<String?>(null) }

    suspend fun load(quiet: Boolean = false) {
        val seq = ++loadSeq
        if (!quiet) loading = true
        try {
            when (val r = app.repository.reports(
                from = selection.fromKey(),
                to = selection.toKey(),
                all = selection.isAll(),
                restaurantId = restaurantId,
            )) {
                is ApiResult.Ok -> {
                    if (seq != loadSeq) return
                    report = r.data
                    offline = false
                    selectedBarDetail = null
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> {
                    if (seq != loadSeq) return
                    offline = true
                    if (!quiet) onMessage(failText(r))
                }
                else -> if (seq == loadSeq) offline = true
            }
        } finally {
            if (seq == loadSeq) loading = false
        }
    }

    fun exportExcel() {
        if (exporting) return
        exporting = true
        scope.launch {
            try {
                when (val r = app.repository.exportReportCsv(
                    from = selection.fromKey(),
                    to = selection.toKey(),
                    all = selection.isAll(),
                    restaurantId = restaurantId,
                )) {
                    is ApiResult.Ok -> {
                        val fileName = reportCsvFileName(selection)
                        val file = withContext(Dispatchers.IO) {
                            val dir = File(context.cacheDir, "reports").apply { mkdirs() }
                            dir.listFiles()?.forEach { old -> if (old.name != fileName) old.delete() }
                            File(dir, fileName).apply { writeBytes(r.data) }
                        }
                        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/csv"
                            putExtra(Intent.EXTRA_STREAM, uri)
                            putExtra(Intent.EXTRA_SUBJECT, fileName)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        context.startActivity(Intent.createChooser(intent, "Hisobotni yuboriş"))
                    }
                    is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                    is ApiResult.Failed -> onMessage(failText(r))
                    is ApiResult.Locked -> onMessage("Biroz kuting.")
                    is ApiResult.Offline -> onMessage("Internet yöq. Qayta urinib köring.")
                }
            } finally {
                exporting = false
            }
        }
    }

    LaunchedEffect(rangeRaw, restaurantId) {
        load()
    }

    val restaurants = report?.restaurantsFilter.orEmpty()
    val selectedRestName = remember(restaurantId, restaurants) {
        restaurants.find { it.id == restaurantId }?.name
    }

    Column(Modifier.fillMaxSize()) {
        DateRangeBar(
            selection = selection,
            onSelect = { rangeRaw = it.serialize() },
            modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp),
            allowAll = true,
        )
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FilterChip(
                selected = restaurantId != null,
                onClick = { if (restaurants.isNotEmpty()) pickerOpen = true },
                label = {
                    Text(
                        selectedRestName ?: "Barça restoranlar",
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                trailingIcon = { Icon(Icons.Filled.ArrowDropDown, contentDescription = null) },
                modifier = Modifier.weight(1f),
            )
            SecondaryButton(
                text = if (exporting) "Yuklanmoqda…" else "Excel",
                onClick = { exportExcel() },
                modifier = Modifier,
                enabled = !exporting && !offline && report != null,
                icon = Icons.Filled.Download,
            )
        }

        PullRefresh(
            onRefresh = {
                if (!refreshing) {
                    refreshing = true
                    scope.launch { try { load(quiet = true) } finally { refreshing = false } }
                }
            },
            refreshing = refreshing,
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (offline && report != null) {
                    item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
                }

                val data = report
                if (data == null) {
                    item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load() } } }
                    return@LazyColumn
                }

                if (data.summary.total == 0) {
                    item(contentType = "empty") {
                        EmptyState(
                            title = "Tanlangan davrda buyurtma yöq",
                            hint = "Boşqa sana oraliği yoki restoranni tanlab köring.",
                            icon = Icons.Filled.BarChart,
                        )
                    }
                    return@LazyColumn
                }

                val s = data.summary
                val cmp = data.compare
                item(contentType = "kpi") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ReportKpiCard(
                                label = "Aylanma",
                                value = somText(s.revenueSom),
                                sub = "Karta ${somText(s.cardSom)} · Naqd ${somText(s.cashSom)}",
                                deltaPct = cmp?.revenuePct,
                                modifier = Modifier.weight(1f),
                            )
                            ReportKpiCard(
                                label = "DS uluşi",
                                value = somText(s.dsShareSom),
                                sub = "Yetkazilgan: ${s.delivered} ta",
                                deltaPct = cmp?.dsSharePct,
                                modifier = Modifier.weight(1f),
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ReportKpiCard(
                                label = "Buyurtmalar",
                                value = "${s.total} ta",
                                sub = "Yetkazildi ${s.delivered} · Bekor ${s.cancelled}",
                                deltaPct = cmp?.totalPct,
                                modifier = Modifier.weight(1f),
                            )
                            ReportKpiCard(
                                label = "Örtaça çek",
                                value = somText(s.avgCheckSom),
                                sub = "Karta ${s.cardOrders} · Naqd ${s.cashOrders}",
                                deltaPct = cmp?.avgCheckPct,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }

                // Bar chart card (hours or days)
                item(contentType = "bars") {
                    val effectiveMode = if (data.byDay.size <= 1 && chartMode == ReportChartMode.DAYS) ReportChartMode.HOURS else chartMode
                    val scale = remember(data, effectiveMode) {
                        if (effectiveMode == ReportChartMode.HOURS) buildHourlyScale(data.byHour)
                        else buildDailyScale(data.byDay)
                    }
                    AdminCard {
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                if (effectiveMode == ReportChartMode.HOURS) "Soatlar böyiça tuşum" else "Kunlar böyiça tuşum",
                                style = MaterialTheme.typography.titleMedium,
                            )
                            Text(
                                scale.unitLabel,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (data.byDay.size > 1) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                ReportChartMode.values().forEach { m ->
                                    FilterChip(
                                        selected = effectiveMode == m,
                                        onClick = { chartMode = m; selectedBarDetail = null },
                                        label = { Text(m.label, style = MaterialTheme.typography.labelMedium) },
                                    )
                                }
                            }
                        }
                        ReportBarStrip(
                            scale = scale,
                            onTap = { selectedBarDetail = it.detailLabel },
                        )
                        selectedBarDetail?.let {
                            Text(it, style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }

                // Restaurants breakdown
                if (data.restaurants.isNotEmpty()) {
                    item(contentType = "restaurants_hdr") { SectionHeader("Restoranlar (${data.restaurants.size})") }
                    item(contentType = "restaurants") {
                        AdminCard {
                            data.restaurants.forEachIndexed { idx, r ->
                                if (idx > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                                Column(
                                    Modifier
                                        .fillMaxWidth()
                                        .clip(MaterialTheme.shapes.small)
                                        .clickable {
                                            restaurantId = if (restaurantId == r.restaurantId) null else r.restaurantId
                                        }
                                        .padding(vertical = 6.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                        Text(r.name, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(somText(r.revenueSom), style = MaterialTheme.typography.titleSmall.merge(AmountStyle))
                                    }
                                    val prep = r.avgPrepMinutes?.let { " · Örtaça tayyorlaş $it daq" } ?: ""
                                    Text(
                                        "${r.delivered}/${r.total} yetkazildi · Bekor ${r.cancelled} · DS ${somText(r.dsShareSom)}$prep",
                                        style = MaterialTheme.typography.bodySmall.merge(AmountStyle),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }

                // Top 10 dishes
                if (data.topDishes.isNotEmpty()) {
                    val maxDish = data.topDishes.first().revenueSom.coerceAtLeast(1L)
                    item(contentType = "top_hdr") { SectionHeader("Eng köp sotilgan taomlar") }
                    item(contentType = "top") {
                        AdminCard {
                            data.topDishes.forEachIndexed { idx, d ->
                                if (idx > 0) Spacer(Modifier.height(4.dp))
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        "${idx + 1}. ${d.name}",
                                        style = MaterialTheme.typography.titleSmall,
                                        modifier = Modifier.weight(1f),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Spacer(Modifier.width(8.dp))
                                    Text("${d.quantity} ta · ${somText(d.revenueSom)}", style = MaterialTheme.typography.bodySmall.merge(AmountStyle))
                                }
                                Text(d.restaurantName, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                LinearProgressIndicator(
                                    progress = { (d.revenueSom.toFloat() / maxDish.toFloat()).coerceIn(0.04f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp)),
                                )
                            }
                        }
                    }
                }

                // Delivery & Customers
                item(contentType = "delivery_customers") {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        AdminCard {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("Yetkaziş turlari", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                                data.delivery.avgDeliveryMinutes?.let {
                                    StatusChip("Örtaça $it daq", Tone.INFO)
                                }
                            }
                            data.delivery.modes.forEachIndexed { idx, m ->
                                if (idx > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(deliveryModeLabel(m.mode), style = MaterialTheme.typography.titleSmall)
                                        val minsText = m.avgMinutes?.let { " · Örtaça $it daq" } ?: ""
                                        Text(
                                            "${m.delivered}/${m.total} ta$minsText",
                                            style = MaterialTheme.typography.bodySmall.merge(AmountStyle),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Text(somText(m.revenueSom), style = MaterialTheme.typography.titleSmall.merge(AmountStyle))
                                }
                            }
                        }

                        val c = data.customers
                        val retPct = if (c.unique > 0) (c.returningCount * 100 / c.unique) else 0
                        AdminCard {
                            Text("Mijozlar", style = MaterialTheme.typography.titleMedium)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                CustomerStat("Jami", "${c.unique}", Modifier.weight(1f))
                                CustomerStat("Yangi", "${c.newCount}", Modifier.weight(1f))
                                CustomerStat("Qaytgan", "${c.returningCount} ($retPct%)", Modifier.weight(1f))
                            }
                        }
                    }
                }

                // Cancel reasons
                if (data.cancelReasons.isNotEmpty()) {
                    item(contentType = "cancel_hdr") { SectionHeader("Bekor sabablari") }
                    item(contentType = "cancel") {
                        AdminCard {
                            data.cancelReasons.forEachIndexed { idx, r ->
                                if (idx > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(r.label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                                    StatusChip("${r.count} ta", Tone.WARN)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (pickerOpen) {
        var picked by remember(restaurantId) { mutableStateOf(restaurantId) }
        ActionSheet(
            title = "Restoran böyiça hisobot",
            subtitle = "Tanlangan restoran buyurtmalari va taomlari körinadi.",
            confirmText = "Qöllaş",
            onConfirm = {
                restaurantId = picked
                pickerOpen = false
            },
            onDismiss = { pickerOpen = false },
        ) {
            PickOption("Barça restoranlar", picked == null, { picked = null })
            restaurants.forEach { rest ->
                PickOption(rest.name, picked == rest.id, { picked = rest.id })
            }
        }
    }
}

@Composable
private fun ReportKpiCard(
    label: String,
    value: String,
    sub: String,
    deltaPct: Int?,
    modifier: Modifier = Modifier,
) {
    AdminCard(modifier = modifier) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f), maxLines = 1)
            deltaBadgeText(deltaPct)?.let { badge ->
                StatusChip(badge, deltaTone(deltaPct))
            }
        }
        Text(value, style = MaterialTheme.typography.titleLarge.merge(AmountStyle), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(sub, style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun ReportBarStrip(
    scale: ReportScale,
    onTap: (ReportBarPoint) -> Unit,
) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        scale.points.forEach { p ->
            val barColor = if (p.isPeak) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)
            Column(
                Modifier
                    .width(28.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { onTap(p) }
                    .padding(vertical = 2.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(Modifier.height(110.dp).fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        if (p.isPeak) {
                            Text(
                                compactUnitValue(p.revenueSom, scale.divisor),
                                style = MaterialTheme.typography.labelSmall.merge(AmountStyle).copy(fontWeight = FontWeight.Bold),
                                maxLines = 1,
                            )
                        }
                        Box(
                            Modifier
                                .fillMaxWidth(0.75f)
                                .fillMaxHeight(if (p.revenueSom > 0L) p.ratio.coerceAtLeast(0.06f) else 0.02f)
                                .clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp))
                                .background(if (p.revenueSom > 0L) barColor else MaterialTheme.colorScheme.surfaceVariant),
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    p.label,
                    style = MaterialTheme.typography.labelSmall.merge(AmountStyle),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun CustomerStat(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleMedium.merge(AmountStyle))
    }
}
