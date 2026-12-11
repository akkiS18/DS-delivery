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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.OrderHistorySummaryDto
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.MetricTile
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class HistoryPeriod(val api: String, val label: String) {
    ALL("ALL", "Hammasi"),
    TODAY("TODAY", "Bugun"),
    DAYS_7("7D", "7 kun"),
    DAYS_30("30D", "30 kun"),
}

private enum class HistoryStage(val api: String, val label: String) {
    ALL("ALL", "Barçasi"),
    DELIVERED("DELIVERED", "Yetkazildi"),
    IN_PROGRESS("IN_PROGRESS", "Jarayonda"),
    CANCELLED("CANCELLED", "Bekor"),
}

/**
 * DS Admin "Buyurtmalar tarixi": all-time / period-filtered order history with stage filter, search, and pagination.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrdersHistoryPane(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current

    var period by rememberSaveable { mutableStateOf(HistoryPeriod.ALL) }
    var stage by rememberSaveable { mutableStateOf(HistoryStage.ALL) }
    var searchInput by rememberSaveable { mutableStateOf("") }
    var activeQuery by rememberSaveable { mutableStateOf("") }

    var summary by remember { mutableStateOf<OrderHistorySummaryDto?>(null) }
    var orders by remember { mutableStateOf<List<TodayOrderDto>?>(null) }
    var hasMore by remember { mutableStateOf(false) }
    var nextOffset by remember { mutableStateOf<Int?>(null) }
    var loading by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(false) }
    var serverUnsupported by remember { mutableStateOf(false) }
    var openOrders by remember { mutableStateOf(setOf<String>()) }

    LaunchedEffect(searchInput) {
        val trimmed = searchInput.trim()
        if (trimmed == activeQuery) return@LaunchedEffect
        delay(400)
        activeQuery = trimmed
    }

    suspend fun loadFirst() {
        loading = true
        when (val r = app.repository.orderHistory(period.api, stage.api, activeQuery.ifEmpty { null }, offset = 0, limit = 30)) {
            is ApiResult.Ok -> {
                summary = r.data.summary
                orders = r.data.list
                hasMore = r.data.hasMore
                nextOffset = r.data.nextOffset
                offline = false
                serverUnsupported = false
            }
            is ApiResult.Unauthorized -> app.watcher.signOutLocally()
            is ApiResult.Failed -> {
                if (r.code == 404) {
                    serverUnsupported = true
                    offline = false
                } else {
                    offline = true
                    onMessage(failText(r))
                }
            }
            else -> offline = true
        }
        loading = false
    }

    fun loadMore() {
        val offset = nextOffset ?: return
        if (loading || loadingMore || !hasMore) return
        loadingMore = true
        scope.launch {
            when (val r = app.repository.orderHistory(period.api, stage.api, activeQuery.ifEmpty { null }, offset = offset, limit = 30)) {
                is ApiResult.Ok -> {
                    val existing = orders.orEmpty()
                    val seen = existing.map { it.code }.toSet()
                    orders = existing + r.data.list.filter { it.code !in seen }
                    summary = r.data.summary
                    hasMore = r.data.hasMore
                    nextOffset = r.data.nextOffset
                    offline = false
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> {
                    offline = true
                    onMessage(failText(r))
                }
                else -> offline = true
            }
            loadingMore = false
        }
    }

    LaunchedEffect(period, stage, activeQuery) {
        openOrders = emptySet()
        loadFirst()
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            HistoryPeriod.values().forEach { p ->
                FilterChip(
                    selected = period == p,
                    onClick = { period = p },
                    label = { Text(p.label, style = MaterialTheme.typography.labelLarge) },
                )
            }
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            HistoryStage.values().forEach { s ->
                FilterChip(
                    selected = stage == s,
                    onClick = { stage = s },
                    label = { Text(s.label, style = MaterialTheme.typography.labelLarge) },
                )
            }
        }
        OutlinedTextField(
            value = searchInput,
            onValueChange = { if (it.length <= 80) searchInput = it },
            singleLine = true,
            placeholder = { Text("Kod, restoran, mijoz yoki telefon…") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            trailingIcon = {
                if (searchInput.isNotEmpty()) {
                    IconButton(onClick = { searchInput = ""; activeQuery = "" }) {
                        Icon(Icons.Filled.Close, contentDescription = "Tozalaş")
                    }
                }
            },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = {
                keyboard?.hide()
                val trimmed = searchInput.trim()
                if (trimmed == activeQuery) scope.launch { loadFirst() } else activeQuery = trimmed
            }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )

        PullRefresh(onRefresh = { scope.launch { loadFirst() } }, modifier = Modifier.weight(1f).fillMaxWidth()) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (serverUnsupported) {
                    item { Notice("Server yangilanmagan: buyurtmalar tarixi hali yoqilmagan.", Tone.WARN) }
                } else if (offline) {
                    item { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
                }

                summary?.let { s ->
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            MetricTile(
                                "Buyurtmalar",
                                s.total.toString(),
                                Modifier.weight(1f),
                                hint = "yetkazildi ${s.delivered} · yölda ${s.inProgress} · bekor ${s.cancelled}",
                            )
                            MetricTile(
                                "Tuşum",
                                somText(s.revenueSom),
                                Modifier.weight(1f),
                                hint = if (s.cashSom > 0) "şundan naqd: ${somText(s.cashSom)}" else "tölangan buyurtmalar",
                            )
                        }
                    }
                }

                val list = orders
                if (list == null && !serverUnsupported) {
                    item { ListPlaceholder(offline) { scope.launch { loadFirst() } } }
                } else if (list != null && list.isEmpty()) {
                    item {
                        EmptyState(
                            title = "Buyurtmalar topilmadi",
                            hint = if (activeQuery.isNotEmpty() || stage != HistoryStage.ALL || period != HistoryPeriod.ALL) {
                                "Qidiruv yoki filtrni özgantirib köring."
                            } else {
                                "Hozirça haqiqiy buyurtmalar yöq."
                            },
                        )
                    }
                } else if (list != null) {
                    items(list, key = { it.code }) { o ->
                        TodayOrderCard(
                            o = o,
                            expanded = o.code in openOrders,
                            onToggle = {
                                openOrders = if (o.code in openOrders) openOrders - o.code else openOrders + o.code
                            },
                        )
                    }
                    if (hasMore && nextOffset != null) {
                        item {
                            SecondaryButton(
                                text = if (loadingMore) "Yuklanmoqda…" else "Yana yuklaş",
                                enabled = !loadingMore && !loading,
                                onClick = { loadMore() },
                            )
                        }
                    }
                }
            }
        }
    }
}
