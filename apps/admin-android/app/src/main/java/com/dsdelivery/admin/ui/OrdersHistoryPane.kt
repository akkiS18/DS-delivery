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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.core.WatchState
import com.dsdelivery.admin.data.AdminRestaurantDto
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.OrderHistorySummaryDto
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.DateRangeBar
import com.dsdelivery.admin.ui.kit.DateSelection
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import com.dsdelivery.admin.ui.kit.SearchField
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.defaultTodaySelection
import com.dsdelivery.admin.ui.kit.parseDateSelection
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class HistoryStage(val api: String, val label: String) {
    ALL("ALL", "Hammasi"),
    IN_PROGRESS("IN_PROGRESS", "Faol"),
    DELIVERED("DELIVERED", "Yetkazilgan"),
    CANCELLED("CANCELLED", "Bekor"),
}

private enum class HistoryPayment(val api: String, val label: String) {
    ALL("ALL", "Tölov: Hammasi"),
    CARD("CARD", "Karta"),
    CASH("CASH", "Naqd"),
}

private enum class HistoryDelivery(val api: String, val label: String) {
    ALL("ALL", "Yetkaziş: Hammasi"),
    TAXI("TAXI", "Taksi"),
    COURIER("COURIER", "Kuryer"),
    SELF("SELF", "Restoran özi"),
    PICKUP("PICKUP", "Olib ketiş"),
}

/** The app bar of the orders list: the search toggle. */
@Composable
fun OrdersBarActions(searchOpen: Boolean, onSearch: () -> Unit) {
    IconButton(onClick = onSearch) {
        Icon(
            if (searchOpen) Icons.Filled.Close else Icons.Filled.Search,
            contentDescription = if (searchOpen) "Qidiruvni yopiş" else "Qidiriş",
        )
    }
}

/**
 * DS Admin "Buyurtmalar": every order in a LinePOS-style date range with status, restaurant, payment, delivery, search and paging.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrdersHistoryPane(
    searchOpen: Boolean,
    state: WatchState,
    actions: ProblemActions,
    onChat: (TodayOrderDto) -> Unit,
    onMessage: (String) -> Unit,
) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()

    var rangeRaw by rememberSaveable { mutableStateOf(defaultTodaySelection().serialize()) }
    val selection = remember(rangeRaw) { parseDateSelection(rangeRaw) }
    var stage by rememberSaveable { mutableStateOf(HistoryStage.ALL) }
    var payment by rememberSaveable { mutableStateOf(HistoryPayment.ALL) }
    var delivery by rememberSaveable { mutableStateOf(HistoryDelivery.ALL) }
    var restaurantId by rememberSaveable { mutableStateOf<String?>(null) }
    var restaurants by remember { mutableStateOf<List<AdminRestaurantDto>>(app.cache.restaurants.orEmpty()) }
    var pickerOpen by remember { mutableStateOf(false) }

    var searchInput by rememberSaveable { mutableStateOf("") }
    var activeQuery by rememberSaveable { mutableStateOf("") }

    var summary by remember { mutableStateOf<OrderHistorySummaryDto?>(null) }
    var orders by remember { mutableStateOf<List<TodayOrderDto>?>(null) }
    var hasMore by remember { mutableStateOf(false) }
    var nextOffset by remember { mutableStateOf<Int?>(null) }
    var loading by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var offline by remember { mutableStateOf(false) }
    var serverUnsupported by remember { mutableStateOf(false) }
    var openOrders by remember { mutableStateOf(setOf<String>()) }
    var loadSeq by remember { mutableIntStateOf(0) }
    var loadMoreJob by remember { mutableStateOf<Job?>(null) }

    LaunchedEffect(Unit) {
        if (restaurants.isEmpty()) {
            when (val r = app.repository.restaurants()) {
                is ApiResult.Ok -> {
                    val sorted = r.data.restaurants.sortedBy { it.name }
                    restaurants = sorted
                    app.cache.restaurants = sorted
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> Unit
            }
        }
    }

    LaunchedEffect(searchInput) {
        val trimmed = searchInput.trim()
        if (trimmed == activeQuery) return@LaunchedEffect
        delay(400)
        activeQuery = trimmed
    }

    suspend fun loadFirst(quiet: Boolean = false) {
        loadMoreJob?.cancel()
        loadMoreJob = null
        loadingMore = false
        val seq = ++loadSeq
        if (!quiet) loading = true
        try {
            val fromKey = selection.fromKey()
            val toKey = selection.toKey()
            val periodApi = if (selection.isAll()) "ALL" else "ALL"
            when (val r = app.repository.orderHistory(
                period = periodApi,
                stage = stage.api,
                q = activeQuery.ifEmpty { null },
                offset = 0,
                limit = 30,
                from = fromKey,
                to = toKey,
                restaurantId = restaurantId,
                payment = payment.api.takeIf { it != "ALL" },
                delivery = delivery.api.takeIf { it != "ALL" },
            )) {
                is ApiResult.Ok -> {
                    if (seq != loadSeq) return
                    summary = r.data.summary
                    orders = r.data.list
                    hasMore = r.data.hasMore
                    nextOffset = r.data.nextOffset
                    offline = false
                    serverUnsupported = false
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> {
                    if (seq != loadSeq) return
                    if (r.code == 404) {
                        serverUnsupported = true
                        offline = false
                    } else {
                        offline = true
                        if (!quiet) onMessage(failText(r))
                    }
                }
                else -> if (seq == loadSeq) offline = true
            }
        } finally {
            if (seq == loadSeq) loading = false
        }
    }

    fun loadMore() {
        val offset = nextOffset ?: return
        if (loading || loadingMore || !hasMore) return
        val seq = loadSeq
        val fromKey = selection.fromKey()
        val toKey = selection.toKey()
        val reqStage = stage.api
        val reqRest = restaurantId
        val reqPay = payment.api.takeIf { it != "ALL" }
        val reqDel = delivery.api.takeIf { it != "ALL" }
        val reqQuery = activeQuery.ifEmpty { null }
        loadingMore = true
        loadMoreJob = scope.launch {
            try {
                when (val r = app.repository.orderHistory(
                    period = "ALL",
                    stage = reqStage,
                    q = reqQuery,
                    offset = offset,
                    limit = 30,
                    from = fromKey,
                    to = toKey,
                    restaurantId = reqRest,
                    payment = reqPay,
                    delivery = reqDel,
                )) {
                    is ApiResult.Ok -> {
                        if (seq != loadSeq) return@launch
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
                        if (seq != loadSeq) return@launch
                        offline = true
                        onMessage(failText(r))
                    }
                    else -> if (seq == loadSeq) offline = true
                }
            } finally {
                if (seq == loadSeq) loadingMore = false
            }
        }
    }

    LaunchedEffect(rangeRaw, stage, restaurantId, payment, delivery, activeQuery) {
        openOrders = emptySet()
        loadFirst()
    }

    // Closing the search field also clears what was searched.
    LaunchedEffect(searchOpen) { if (!searchOpen && searchInput.isNotEmpty()) { searchInput = ""; activeQuery = "" } }
    // Running orders change by themselves: the first page is re-read quietly while nothing more was loaded below it.
    LifecyclePollEffect(intervalMs = 20_000) { if (orders != null && !loading && !loadingMore && (orders?.size ?: 0) <= 30) loadFirst(quiet = true) }

    val nowMs = rememberTicker(remember(state.items) { state.items.any { it.ageSeconds != null } })
    val running = remember(orders) { orders.orEmpty().filter { it.stage == "IN_PROGRESS" } }
    val finished = remember(orders) { orders.orEmpty().filter { it.stage != "IN_PROGRESS" } }
    val merged = remember(running, state.items) { mergeAttention(running, state.items) }
    fun toggle(code: String) { openOrders = if (code in openOrders) openOrders - code else openOrders + code }
    val selectedRestName = remember(restaurantId, restaurants) { restaurants.find { it.id == restaurantId }?.name }

    Column(Modifier.fillMaxSize()) {
        DateRangeBar(
            selection = selection,
            onSelect = { rangeRaw = it.serialize() },
            modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp),
            allowAll = true,
        )
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            HistoryStage.values().forEach { st ->
                val n = summary?.let {
                    when (st) {
                        HistoryStage.ALL -> it.total
                        HistoryStage.IN_PROGRESS -> it.inProgress
                        HistoryStage.DELIVERED -> it.delivered
                        HistoryStage.CANCELLED -> it.cancelled
                    }
                }
                FilterChip(
                    selected = stage == st,
                    onClick = { stage = st },
                    label = { Text(st.label + (n?.let { " $it" } ?: ""), style = MaterialTheme.typography.labelMedium.merge(AmountStyle)) },
                )
            }
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            FilterChip(
                selected = restaurantId != null,
                onClick = { pickerOpen = true },
                label = { Text(selectedRestName ?: "Barça restoranlar", style = MaterialTheme.typography.labelMedium) },
                trailingIcon = { Icon(Icons.Filled.ArrowDropDown, contentDescription = null) },
            )
            FilterChip(
                selected = payment != HistoryPayment.ALL,
                onClick = {
                    val vals = HistoryPayment.values()
                    payment = vals[(payment.ordinal + 1) % vals.size]
                },
                label = { Text(payment.label, style = MaterialTheme.typography.labelMedium) },
            )
            FilterChip(
                selected = delivery != HistoryDelivery.ALL,
                onClick = {
                    val vals = HistoryDelivery.values()
                    delivery = vals[(delivery.ordinal + 1) % vals.size]
                },
                label = { Text(delivery.label, style = MaterialTheme.typography.labelMedium) },
            )
        }
        if (searchOpen) SearchField(
            value = searchInput,
            onValueChange = {
                searchInput = it
                if (it.isEmpty()) activeQuery = ""
            },
            placeholder = "Qidiruv",
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            onSearch = {
                val trimmed = searchInput.trim()
                if (trimmed == activeQuery) scope.launch { loadFirst() } else activeQuery = trimmed
            },
        )

        PullRefresh(
            onRefresh = {
                if (!refreshing) {
                    refreshing = true
                    scope.launch { try { loadFirst() } finally { refreshing = false } }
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
                if (serverUnsupported) {
                    item(contentType = "notice") { Notice("Server yangilanmagan: buyurtmalar tarixi hali yoqilmagan.", Tone.WARN) }
                } else if (offline) {
                    item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
                }

                summary?.let { sum ->
                    item(contentType = "summary") {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Yetkazilgan ${sum.delivered} ta", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                            Text(somText(sum.revenueSom), style = MaterialTheme.typography.titleSmall.merge(AmountStyle))
                        }
                    }
                }

                val list = orders
                if (list == null && !serverUnsupported) {
                    item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { loadFirst() } } }
                } else if (list != null && list.isEmpty()) {
                    item(contentType = "empty") {
                        EmptyState(
                            title = "Buyurtmalar topilmadi",
                            hint = if (activeQuery.isNotEmpty() || stage != HistoryStage.ALL || !selection.isAll() || restaurantId != null || payment != HistoryPayment.ALL || delivery != HistoryDelivery.ALL) {
                                "Qidiruv, filtr yoki sana oraliğini özgartirib köring."
                            } else {
                                "Hozirça haqiqiy buyurtmalar yöq."
                            },
                        )
                    }
                } else if (list != null) {
                    if (running.isNotEmpty()) {
                        if (stage == HistoryStage.ALL) item(contentType = "header") { SectionHeader("Faol") }
                        items(urgentFirst(running, merged), key = { it.code }, contentType = { "order" }) { o ->
                            OrderCard(o, merged.of(o), actions, nowMs, onChat, expanded = o.code in openOrders, onToggle = { toggle(o.code) }, onManaged = { scope.launch { loadFirst(quiet = true) } })
                        }
                    }
                    if (finished.isNotEmpty()) {
                        if (stage == HistoryStage.ALL) item(contentType = "header") { SectionHeader("Yakunlangan") }
                        items(finished, key = { it.code }, contentType = { "done" }) { o ->
                            if (o.code in openOrders) OrderCard(o, emptyList(), actions, nowMs, onChat, onToggle = { toggle(o.code) }, onManaged = { scope.launch { loadFirst(quiet = true) } })
                            else FinishedRow(o) { toggle(o.code) }
                        }
                    }
                    if (hasMore && nextOffset != null) {
                        item(contentType = "load_more") {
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

    if (pickerOpen) {
        var picked by remember(restaurantId) { mutableStateOf(restaurantId) }
        ActionSheet(
            title = "Restoran böyiça filtr",
            subtitle = "Faqat tanlangan restoran buyurtmalari körinadi.",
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
