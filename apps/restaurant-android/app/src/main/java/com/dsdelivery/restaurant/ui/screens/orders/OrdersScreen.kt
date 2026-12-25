package com.dsdelivery.restaurant.ui.screens.orders

import com.dsdelivery.restaurant.ui.components.ReadyChoiceDialog
import androidx.compose.foundation.background
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import com.dsdelivery.restaurant.data.model.Order
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.PhoneInTalk
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.runtime.saveable.rememberSaveable
import com.dsdelivery.restaurant.data.model.formatClock
import com.dsdelivery.restaurant.data.model.PauseChoice
import com.dsdelivery.restaurant.data.model.ShortageAnswer
import com.dsdelivery.restaurant.ui.components.ShortageAnswerStrip
import com.dsdelivery.restaurant.ui.components.ShortageSheet
import com.dsdelivery.restaurant.data.model.TimedPause
import com.dsdelivery.restaurant.ui.components.PauseSheet
import com.dsdelivery.restaurant.ui.components.TimedPauseCard
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalView
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.dsdelivery.restaurant.ui.components.ActionConfirmDialog
import com.dsdelivery.restaurant.ui.components.EmptyView
import com.dsdelivery.restaurant.ui.components.ErrorView
import com.dsdelivery.restaurant.ui.components.LoadingView
import com.dsdelivery.restaurant.ui.components.DsSwitch
import com.dsdelivery.restaurant.ui.components.HeaderIcon
import com.dsdelivery.restaurant.ui.components.MainHeader
import com.dsdelivery.restaurant.ui.components.NewOrderCard
import com.dsdelivery.restaurant.ui.components.NoticeStrip
import com.dsdelivery.restaurant.ui.components.NoticeTone
import com.dsdelivery.restaurant.ui.components.OrderRow
import com.dsdelivery.restaurant.ui.components.SearchBox
import com.dsdelivery.restaurant.ui.components.StatusCircle
import com.dsdelivery.restaurant.ui.components.isFresh
import com.dsdelivery.restaurant.ui.theme.AcceptBlue
import com.dsdelivery.restaurant.ui.theme.CookingBlue
import com.dsdelivery.restaurant.ui.components.PullRefresh
import com.dsdelivery.restaurant.ui.components.rememberNowElapsed
import com.dsdelivery.restaurant.ui.preview.SampleData
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.DSRestaurantTheme
import com.dsdelivery.restaurant.ui.theme.SuccessGreen

/** What the reception button in the title bar can do; null hides it. */
class PauseActions(val pause: (PauseChoice) -> Unit, val extend: () -> Unit, val resume: () -> Unit)

@Composable
fun OrdersScreen(
    viewModel: OrdersViewModel,
    onNavigateToOrderDetail: (orderId: String) -> Unit,
    modifier: Modifier = Modifier,
    /** The kitchen bell is sounding: a strip with a mute button is shown. */
    alarmRinging: Boolean = false,
    onSilence: () -> Unit = {},
    /** Somebody is talking on this phone: orders wait silently until the call ends. */
    heldByCall: Boolean = false,
    /** This phone is off duty (its bell is off): a strip says so and offers to switch it back on. */
    dutyOff: Boolean = false,
    onDutyOn: () -> Unit = {},
    /** Battery / notification / volume / full-screen permission is restricted on this phone. */
    backgroundWarning: Boolean = false,
    onOpenBackgroundSettings: () -> Unit = {},
    /** Reception switch in the title bar (Ochiq / Tanaffus); null hides it. */
    isPaused: Boolean = false,
    timedPause: TimedPause? = null,
    pauseBusy: Boolean = false,
    pauseActions: PauseActions? = null,
    /** Picture of a dish by its name, for the new-order card. */
    photoOf: (dish: String) -> String? = { null },
    /** Shown on the Tarix page while it is closed (the 4-digit finance code pad); null = a plain "Tarix yopiq" notice. */
    historyLockedContent: (@Composable () -> Unit)? = null,
    /** What customers answered about a dish that ran out. */
    shortageAnswers: List<ShortageAnswer> = emptyList(),
    onAnswerSeen: (orderId: String) -> Unit = {},
    /** Receipts that did not come out of the printer. */
    printerNotice: @Composable () -> Unit = {}
) {
    val state by viewModel.uiState.collectAsState()

    // Silent: the list stays on screen, no spinner (audit B13). A newer load cancels an older one, so a parallel resume load costs one request.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.loadOrders(isRefresh = true, silent = true) }

    OrdersContent(
        state = state,
        onRefresh = { viewModel.loadOrders(isRefresh = true) },
        onFilterSelected = viewModel::selectFilter,
        onSearchQueryChange = viewModel::onSearchQueryChange,
        onManualOrderIdChange = viewModel::onManualOrderIdChange,
        onSearchOrderById = { viewModel.searchOrderById(onFound = { onNavigateToOrderDetail(it.id) }) },
        onLoadMore = viewModel::loadMore,
        onDismissNotice = viewModel::dismissNotice,
        onDismissError = viewModel::dismissError,
        onOrderClick = onNavigateToOrderDetail,
        onAcknowledge = viewModel::acknowledgeOrder,
        onMarkReady = viewModel::markReady,
        onSelfDelivered = viewModel::markSelfDelivered,
        alarmRinging = alarmRinging,
        onSilence = onSilence,
        heldByCall = heldByCall,
        dutyOff = dutyOff,
        onDutyOn = onDutyOn,
        backgroundWarning = backgroundWarning,
        onOpenBackgroundSettings = onOpenBackgroundSettings,
        isPaused = isPaused,
        timedPause = timedPause,
        pauseBusy = pauseBusy,
        pauseActions = pauseActions,
        photoOf = photoOf,
        historyLockedContent = historyLockedContent,
        shortageAnswers = shortageAnswers,
        onAnswerSeen = onAnswerSeen,
        printerNotice = printerNotice,
        onAskShortage = viewModel::askShortage,
        onWithdrawShortage = viewModel::withdrawShortage,
        modifier = modifier
    )
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun OrdersContent(
    state: OrdersUiState,
    onRefresh: () -> Unit,
    onFilterSelected: (OrderFilter) -> Unit,
    onSearchQueryChange: (String) -> Unit,
    onManualOrderIdChange: (String) -> Unit,
    onSearchOrderById: () -> Unit,
    onLoadMore: () -> Unit,
    onDismissNotice: () -> Unit,
    onDismissError: () -> Unit,
    onOrderClick: (orderId: String) -> Unit,
    modifier: Modifier = Modifier,
    onAcknowledge: ((orderId: String) -> Unit)? = null,
    onMarkReady: ((orderId: String, selfDelivery: Boolean) -> Unit)? = null,
    onSelfDelivered: ((orderId: String) -> Unit)? = null,
    alarmRinging: Boolean = false,
    onSilence: () -> Unit = {},
    heldByCall: Boolean = false,
    dutyOff: Boolean = false,
    onDutyOn: () -> Unit = {},
    backgroundWarning: Boolean = false,
    onOpenBackgroundSettings: () -> Unit = {},
    isPaused: Boolean = false,
    timedPause: TimedPause? = null,
    pauseBusy: Boolean = false,
    pauseActions: PauseActions? = null,
    photoOf: (dish: String) -> String? = { null },
    historyLockedContent: (@Composable () -> Unit)? = null,
    shortageAnswers: List<ShortageAnswer> = emptyList(),
    onAnswerSeen: (orderId: String) -> Unit = {},
    printerNotice: @Composable () -> Unit = {},
    onAskShortage: ((orderId: String, itemIds: List<String>, menu: String) -> Unit)? = null,
    onWithdrawShortage: ((orderId: String) -> Unit)? = null
) {
    // The kitchen watches this screen: it must not dim or lock while it is open.
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    var confirmPause by remember { mutableStateOf(false) }
    var searchOpen by rememberSaveable { mutableStateOf(false) }
    if (confirmPause && pauseActions != null && !isPaused) {
        PauseSheet(onPause = { confirmPause = false; pauseActions.pause(it) }, onDismiss = { confirmPause = false })
    } else if (confirmPause && pauseActions != null) {
        ActionConfirmDialog(
            title = "Qabulni yoqasizmi?",
            message = "Mijozlar yana buyurtma bera oladi.",
            confirmText = "Yoqish",
            confirmButtonColor = BrandPrimary,
            onConfirm = { confirmPause = false; pauseActions.resume() },
            onDismiss = { confirmPause = false }
        )
    }
    // "Bitta taom tugagan": which dish, and what happens to it in the menu.
    var shortageFor by remember { mutableStateOf<String?>(null) }
    shortageFor?.let { id ->
        val target = state.findOrder(id)
        if (target != null && onAskShortage != null) {
            ShortageSheet(target, onAsk = { items, menu -> shortageFor = null; onAskShortage(id, items, menu) }, onDismiss = { shortageFor = null })
        }
    }
    // "Tayyor" cannot be taken back (the customer is told, the taxi is called), so the list asks once.
    var confirmReadyFor by remember { mutableStateOf<String?>(null) }
    confirmReadyFor?.let { id ->
        val target = state.findOrder(id)
        if (target?.pickup == true) {
            // The customer collects it: no taxi, the customer is told to come.
            ActionConfirmDialog(
                title = "Buyurtma tayyor",
                message = "Taksi chaqirilmaydi. Mijozga «Buyurtmangiz tayyor, olib keting» xabari boradi.",
                confirmText = "Tayyor",
                confirmButtonColor = SuccessGreen,
                onConfirm = { confirmReadyFor = null; onMarkReady?.invoke(id, false) },
                onDismiss = { confirmReadyFor = null }
            )
        } else if (target?.walkOk == true) {
            // The customer allowed walking delivery: the restaurant chooses who brings it.
            ReadyChoiceDialog(
                order = target,
                onSelf = { confirmReadyFor = null; onMarkReady?.invoke(id, true) },
                onTaxi = { confirmReadyFor = null; onMarkReady?.invoke(id, false) },
                onDismiss = { confirmReadyFor = null }
            )
        } else if (target?.isCourier == true) {
            ActionConfirmDialog(
                title = "Buyurtma tayyor",
                message = "DS kuryeriga xabar yuboriladi.",
                confirmText = "Tayyor",
                confirmButtonColor = SuccessGreen,
                onConfirm = { confirmReadyFor = null; onMarkReady?.invoke(id, false) },
                onDismiss = { confirmReadyFor = null }
            )
        } else {
            ActionConfirmDialog(
                title = "Buyurtma tayyor",
                message = "Taksi operatoriga xabar yuboriladi.",
                confirmText = "Tayyor",
                confirmButtonColor = SuccessGreen,
                onConfirm = { confirmReadyFor = null; onMarkReady?.invoke(id, false) },
                onDismiss = { confirmReadyFor = null }
            )
        }
    }
    // "Yetkazildi" cannot be taken back either: it completes the order and books the commission.
    var confirmDeliveredFor by remember { mutableStateOf<String?>(null) }
    confirmDeliveredFor?.let { id ->
        val handOver = state.findOrder(id)?.pickup == true
        ActionConfirmDialog(
            title = if (handOver) "Mijozga berildimi?" else "Yetkazildimi?",
            message = if (handOver) "Buyurtmani mijozga berganingizni tasdiqlaysiz. Buyurtma yakunlanadi, bu qaytarilmaydi."
                else "Buyurtma mijozga yetkazilganini tasdiqlaysiz. Bu qaytarilmaydi.",
            confirmText = if (handOver) "Mijozga berildi" else "Yetkazildi",
            confirmButtonColor = SuccessGreen,
            onConfirm = { confirmDeliveredFor = null; onSelfDelivered?.invoke(id) },
            onDismiss = { confirmDeliveredFor = null }
        )
    }
    // One ticker for the whole list: more often while a customer is being asked about a missing dish, otherwise every 15 s (minutes on the cards).
    val asking = (state.orders + state.ordersByFilter.values.flatten()).any { it.shortage?.open == true }
    val nowElapsed = rememberNowElapsed(periodMs = if (asking) 5_000L else 15_000L)

    // Owner 2026-11-24: a light sideways swipe moves between Yangi / Tayyorlanmoqda / Tayyor / Kutilmoqda / Tarix, like Telegram's folders.
    // A fifth of the width (or a quick flick) is enough to turn the page.
    val attentionMode = state.selectedFilter == OrderFilter.ATTENTION
    val pagerState = rememberPagerState(initialPage = SWIPE_TABS.indexOf(state.selectedFilter).coerceAtLeast(0)) { SWIPE_TABS.size }
    val scope = rememberCoroutineScope()
    val latestState by rememberUpdatedState(state)
    val latestOnFilterSelected by rememberUpdatedState(onFilterSelected)
    // The tab is selected (and its list refreshed) once the page has settled, not on every frame of the drag.
    LaunchedEffect(pagerState) {
        snapshotFlow { pagerState.settledPage }.collect { page ->
            if (latestState.selectedFilter != OrderFilter.ATTENTION) latestOnFilterSelected(SWIPE_TABS[page])
        }
    }
    // The tab changed without a swipe (E‘tibor kerak's "Orqaga", a chip tapped there): the pages follow.
    LaunchedEffect(state.selectedFilter) {
        val i = SWIPE_TABS.indexOf(state.selectedFilter)
        if (i >= 0 && i != pagerState.settledPage && !pagerState.isScrollInProgress) pagerState.scrollToPage(i)
    }
    val onTabClick: (OrderFilter) -> Unit = { filter ->
        val i = SWIPE_TABS.indexOf(filter)
        if (attentionMode || i < 0) onFilterSelected(filter) else scope.launch { pagerState.animateScrollToPage(i) }
    }

    Scaffold(
        topBar = {
            MainHeader("Buyurtmalar") {
                HeaderIcon(if (searchOpen) Icons.Default.Clear else Icons.Default.Search, if (searchOpen) "Qidiruvni yopish" else "Qidirish") {
                    if (searchOpen) onSearchQueryChange("")
                    searchOpen = !searchOpen
                }
                // Reception of the whole restaurant. Both directions ask first, so the switch moves only once the server has agreed.
                if (pauseActions != null) DsSwitch(checked = !isPaused, label = "Buyurtma qabuli", onChange = { confirmPause = true }, modifier = Modifier.padding(start = 4.dp, end = 12.dp))
            }
        },
        containerColor = Color.White,
        modifier = modifier
    ) { innerPadding ->
        PullRefresh(isRefreshing = state.isRefreshing, onRefresh = onRefresh, modifier = Modifier.fillMaxSize().padding(innerPadding).background(Color.White)) {
        Column(modifier = Modifier.fillMaxSize()) {
            if (searchOpen) SearchBox(state.searchQuery, onSearchQueryChange, Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
            // The lit circle is the page being shown (it follows the swipe).
            val shownFilter = if (attentionMode) OrderFilter.ATTENTION else SWIPE_TABS[pagerState.currentPage]
            Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 2.dp)) {
                SWIPE_TABS.forEach { filter ->
                    val (count, color) = when (filter) {
                        OrderFilter.NEW -> state.newOrdersCount to AcceptBlue
                        OrderFilter.COOKING -> state.cookingOrdersCount to CookingBlue
                        OrderFilter.READY -> state.readyOrdersCount to SuccessGreen
                        OrderFilter.WAITING -> state.waitingOrdersCount to null
                        OrderFilter.HISTORY, OrderFilter.ATTENTION -> 0 to null
                    }
                    StatusCircle(filter.title, count, color, selected = shownFilter == filter, locked = filter == OrderFilter.HISTORY, onClick = { onTabClick(filter) }, modifier = Modifier.weight(1f))
                }
            }
            if (alarmRinging) NoticeStrip("Yangi buyurtma kutmoqda!", NoticeTone.DANGER, action = "Ovozni o‘chirish", onAction = onSilence)
            if (heldByCall) NoticeStrip("Telefonda gaplashyapsiz: ovoz jim", NoticeTone.CALM, detail = "Suhbat tugashi bilan qo‘ng‘iroq chaladi.", icon = Icons.Default.PhoneInTalk)
            printerNotice()
            shortageAnswers.forEach { a -> ShortageAnswerStrip(a, onOpen = { onOrderClick(a.orderId) }, onSeen = { onAnswerSeen(a.orderId) }) }
            // Offline: no new order can arrive, so it is a red bar, not a grey hint (audit A5).
            if (state.pollFailed) NoticeStrip(
                "Internet yo‘q", NoticeTone.DANGER, icon = Icons.Default.WifiOff, action = "Qayta urinish", onAction = onRefresh,
                detail = "Yangi buyurtma kelmaydi." + (state.lastUpdatedAtMillis?.let { " Oxirgisi: ${formatClock(it)}" } ?: "")
            )
            if (dutyOff) NoticeStrip("Bu telefon jim: qo‘ng‘iroq chalmaydi", action = "Yoqish", onAction = onDutyOn)
            if (backgroundWarning) NoticeStrip("Ekran o‘chsa buyurtma kechikishi mumkin", action = "Sozlash", onAction = onOpenBackgroundSettings)
            // Reception switched off for the whole restaurant: said in words too, not only by the switch.
            if (isPaused && pauseActions != null && timedPause != null) {
                TimedPauseCard(timedPause, pauseBusy, onExtend = pauseActions.extend, onResume = pauseActions.resume, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
            } else if (isPaused && pauseActions != null) {
                NoticeStrip("Qabul to‘xtatilgan: mijozlar buyurtma bera olmaydi", action = "Yoqish", onAction = { confirmPause = true })
            }
            if (attentionMode) NoticeStrip("E‘tibor kerak buyurtmalar", action = "Orqaga", onAction = { onFilterSelected(OrderFilter.NEW) })
            else if (state.attentionOrdersCount > 0) NoticeStrip(
                "${state.attentionOrdersCount} ta buyurtmaga e‘tibor kerak", icon = Icons.Default.Warning, action = "Ko‘rish", onAction = { onFilterSelected(OrderFilter.ATTENTION) }
            )
            if (state.errorMessage != null && (state.orders.isNotEmpty() || (state.selectedFilter == OrderFilter.NEW && state.board(emptyList()).isNotEmpty()))) NoticeStrip(state.errorMessage, NoticeTone.DANGER, action = "Yopish", onAction = onDismissError)

            // Main content: E‘tibor kerak is a single list; the five tabs are pages side by side. The page next to the visible one shows the
            // list it had last time (kept by the view model) and is refreshed when the swipe settles on it.
            val readyClick: ((String) -> Unit)? = if (onMarkReady != null) ({ id -> confirmReadyFor = id }) else null
            val shortageClick: ((String) -> Unit)? = if (onAskShortage != null) ({ id -> shortageFor = id }) else null
            val deliveredClick: ((String) -> Unit)? = if (onSelfDelivered != null) ({ id -> confirmDeliveredFor = id }) else null
            val page: @Composable (OrderFilter) -> Unit = { filter ->
                val cached = state.ordersByFilter[filter]
                val shown = if (filter == OrderFilter.NEW) state.board(state.orders) else state.filteredOrders
                when {
                    filter == OrderFilter.HISTORY && state.historyLocked -> {
                        if (historyLockedContent != null) historyLockedContent()
                        else LazyColumn(modifier = Modifier.fillMaxSize()) {
                            item { EmptyView(title = "Tarix yopiq", subtitle = "Moliya kodi bilan ochiladi.", modifier = Modifier.fillParentMaxSize()) }
                        }
                    }
                    filter == state.selectedFilter -> OrdersPage(
                        filter = filter,
                        orders = shown,
                        // Nothing new, but something is cooking: the list stays, no spinner and no error page over it.
                        isLoading = state.isLoading && shown.isEmpty(),
                        errorMessage = if (shown.isEmpty()) state.errorMessage else null,
                        hasMore = state.hasMore && state.searchQuery.isBlank(),
                        isLoadingMore = state.isLoadingMore,
                        searching = state.searchQuery.isNotEmpty(),
                        prepBusyId = state.prepBusyId,
                        readyBusyId = state.readyBusyId,
                        nowElapsed = nowElapsed,
                        onRetry = onRefresh,
                        onLoadMore = onLoadMore,
                        onOrderClick = onOrderClick,
                        onAcknowledge = onAcknowledge,
                        onReady = readyClick,
                        onDelivered = deliveredClick,
                        onShortage = shortageClick,
                        onWithdraw = onWithdrawShortage,
                        photoOf = photoOf
                    )
                    else -> OrdersPage(
                        filter = filter,
                        orders = if (filter == OrderFilter.NEW) state.board(cached.orEmpty()) else cached?.let(state::applySearch).orEmpty(),
                        isLoading = cached == null,
                        errorMessage = null,
                        hasMore = false,
                        isLoadingMore = false,
                        searching = state.searchQuery.isNotEmpty(),
                        prepBusyId = state.prepBusyId,
                        readyBusyId = state.readyBusyId,
                        nowElapsed = nowElapsed,
                        onRetry = onRefresh,
                        onLoadMore = onLoadMore,
                        onOrderClick = onOrderClick,
                        onAcknowledge = onAcknowledge,
                        onReady = readyClick,
                        onDelivered = deliveredClick,
                        onShortage = shortageClick,
                        onWithdraw = onWithdrawShortage,
                        photoOf = photoOf
                    )
                }
            }
            if (attentionMode) {
                page(OrderFilter.ATTENTION)
            } else {
                HorizontalPager(
                    state = pagerState,
                    modifier = Modifier.fillMaxSize(),
                    beyondBoundsPageCount = 1,
                    flingBehavior = PagerDefaults.flingBehavior(state = pagerState, snapPositionalThreshold = 0.2f),
                    key = { SWIPE_TABS[it].name },
                    verticalAlignment = Alignment.Top
                ) { i -> page(SWIPE_TABS[i]) }
            }
        }
        }
    }
}

/** One tab's list: spinner, error, empty notice or the order cards with "Yana ko‘rsatish". */
@Composable
private fun OrdersPage(
    filter: OrderFilter,
    orders: List<Order>,
    isLoading: Boolean,
    errorMessage: String?,
    hasMore: Boolean,
    isLoadingMore: Boolean,
    searching: Boolean,
    prepBusyId: String?,
    readyBusyId: String?,
    nowElapsed: State<Long>,
    onRetry: () -> Unit,
    onLoadMore: () -> Unit,
    onOrderClick: (orderId: String) -> Unit,
    onAcknowledge: ((orderId: String) -> Unit)?,
    onReady: ((orderId: String) -> Unit)?,
    onDelivered: ((orderId: String) -> Unit)?,
    onShortage: ((orderId: String) -> Unit)?,
    onWithdraw: ((orderId: String) -> Unit)?,
    photoOf: (dish: String) -> String?
) {
    when {
        isLoading -> {
            LoadingView(message = "Yuklanmoqda...")
        }
        errorMessage != null -> {
            ErrorView(message = errorMessage, onRetry = onRetry)
        }
        orders.isEmpty() -> {
            // A scrollable (empty) list, so the pull-down gesture also works when there is nothing to show yet.
            LazyColumn(modifier = Modifier.fillMaxSize()) {
                item {
                    EmptyView(
                        title = when {
                            searching -> "Hech narsa topilmadi"
                            filter == OrderFilter.NEW -> "Hozircha buyurtma yo‘q"
                            filter == OrderFilter.COOKING -> "Pishayotgan buyurtma yo‘q"
                            filter == OrderFilter.READY -> "Tayyor buyurtma yo‘q"
                            filter == OrderFilter.WAITING -> "Kutilayotgan buyurtma yo‘q"
                            else -> "Buyurtma yo‘q"
                        },
                        subtitle = if (!searching && filter == OrderFilter.NEW) "Yangisi kelsa, telefon jiringlaydi." else null,
                        modifier = Modifier.fillParentMaxSize()
                    )
                }
            }
        }
        else -> {
            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(top = 6.dp, bottom = 24.dp)) {
                items(items = orders, key = { it.id }) { order ->
                    if (order.isFresh) NewOrderCard(
                        order = order, nowElapsed = nowElapsed, photoOf = photoOf, onClick = { onOrderClick(order.id) },
                        onAcknowledge = onAcknowledge?.takeIf { order.needsPrepChoice }?.let { f -> { f(order.id) } }, busy = prepBusyId == order.id,
                        onShortage = onShortage?.let { f -> { f(order.id) } }, onWithdraw = onWithdraw?.let { f -> { f(order.id) } }
                    ) else OrderRow(
                        order = order, nowElapsed = nowElapsed, onClick = { onOrderClick(order.id) },
                        onReady = onReady?.let { f -> { f(order.id) } }, onDelivered = onDelivered?.let { f -> { f(order.id) } },
                        busy = readyBusyId == order.id || prepBusyId == order.id, onWithdraw = onWithdraw?.let { f -> { f(order.id) } }
                    )
                }
                if (hasMore) {
                    item(key = "load-more") {
                        OutlinedButton(
                            onClick = onLoadMore,
                            enabled = !isLoadingMore,
                            modifier = Modifier.fillMaxWidth().padding(12.dp)
                        ) {
                            if (isLoadingMore) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            } else {
                                Text("Yana ko‘rsatish")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun OrdersScreenPreview() {
    DSRestaurantTheme {
        OrdersContent(
            state = OrdersUiState(
                orders = SampleData.sampleOrders,
                selectedFilter = OrderFilter.NEW
            ),
            onRefresh = {},
            onFilterSelected = {},
            onSearchQueryChange = {},
            onManualOrderIdChange = {},
            onSearchOrderById = {},
            onLoadMore = {},
            onDismissNotice = {},
            onDismissError = {},
            onOrderClick = {}
        )
    }
}
