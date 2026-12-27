package com.dsdelivery.admin.ui

import android.content.Context
import android.os.PowerManager
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.DeliveryDining
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.LocalTaxi
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.R
import com.dsdelivery.admin.core.WatchState
import com.dsdelivery.admin.core.ticketOf
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.AttentionItem
import com.dsdelivery.admin.data.ServerHealthDto
import com.dsdelivery.admin.data.Severity
import com.dsdelivery.admin.data.TodayDto
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.BarIcon
import com.dsdelivery.admin.ui.kit.BarSearchField
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.CompactTile
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListRow
import com.dsdelivery.admin.ui.kit.LoadingSkeleton
import com.dsdelivery.admin.ui.kit.MetricTile
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.StripRow
import com.dsdelivery.update.UpdateTexts
import com.dsdelivery.update.rememberUpdateUi
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** What must be true for the phone to ring reliably. Checked every time the app comes back to the screen. */
data class Readiness(val notifications: Boolean, val battery: Boolean, val volume: Boolean, val fullScreen: Boolean, val popups: Boolean) {
    val allGood: Boolean get() = notifications && battery && volume && fullScreen && popups

    companion object {
        fun read(context: Context): Readiness {
            val app = AdminApp.instance
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            return Readiness(
                notifications = app.notifier.canPost(),
                battery = pm.isIgnoringBatteryOptimizations(context.packageName),
                volume = app.alarm.volumeFraction() >= 0.5f,
                fullScreen = app.notifier.canFullScreen(),
                popups = app.notifier.popupsAllowed(),
            )
        }
    }
}

/** The four bottom tabs, icons only (owner 2026-12-21; the label is read out by a screen reader): everything else is reached from "Yana" or from a card on "Diqqat". */
private enum class Tab(val label: String, val title: String) {
    ATTENTION("Diqqat", "DS Admin"), MONEY("Pul", "Pul"), SUPPORT("Murojaat", "Murojaatlar"), MORE("Yana", "Yana")
}

/** The screens listed under "Yana". SETTINGS is last on purpose. */
private enum class MoreItem(val label: String, val hint: String) {
    ORDERS("Buyurtmalar", "Faol, yetkazilgan va bekor qilinganlar, qidiruv"),
    REPORTS("Hisobot", "Aylanma, DS uluşi, restoranlar, grafiklar va Excel"),
    RESTAURANTS("Restoranlar", "Restoranlar röyxati va sozlamalari"),
    COURIERS("Kuryerlar", "Xarita, yetkazişlar, narxlar va hisob"),
    TAXI("Taksi", "Taksi kompaniyalari va sörovlar"),
    CUSTOMERS("Mijozlar", "Ogohlantirişlar va bloklar"),
    PROMO("Aksiya", "Bannerlar va aksiyalar"),
    LANDMARKS("Joylar", "Xaritadagi nomli joylar"),
    PLATFORM("Platforma", "Tölov, naqd, narx va reyting sozlamalari"),
    SETTINGS("Sozlamalar", "Signal, ovoz va navbatçilik"),
}

private fun MoreItem.icon() = when (this) {
    MoreItem.ORDERS -> Icons.AutoMirrored.Filled.ReceiptLong
    MoreItem.REPORTS -> Icons.Filled.BarChart
    MoreItem.RESTAURANTS -> Icons.Filled.Restaurant
    MoreItem.COURIERS -> Icons.Filled.DeliveryDining
    MoreItem.TAXI -> Icons.Filled.LocalTaxi
    MoreItem.CUSTOMERS -> Icons.Filled.People
    MoreItem.PROMO -> Icons.Filled.LocalOffer
    MoreItem.LANDMARKS -> Icons.Filled.Place
    MoreItem.PLATFORM -> Icons.Filled.Tune
    MoreItem.SETTINGS -> Icons.Filled.Settings
}

/** Where an attention item is dealt with: a tab, and inside it a place in "Pul" (money) or a list entry (more). */
private data class Dest(val tab: Tab, val money: MoneyTarget? = null, val more: MoreItem? = null, val ticket: String? = null, val courierSettings: Boolean = false) {
    val label: String get() = money?.page?.title ?: more?.label ?: tab.label
}

/** null = the card itself is all there is to it (call the restaurant, or wait). */
private fun destFor(kind: String): Dest? = when (kind) {
    "MONEY_REVIEW", "PAYMENT_UNVERIFIED", "REFUND_DISPUTED", "REFUND_POOL_DUE" -> Dest(Tab.MONEY, money = MoneyTarget(MoneyTab.FIRST))
    "CARD_PENDING", "CARD_TURN_MID", "CARD_TURN_HIGH" -> Dest(Tab.MONEY, money = MoneyTarget(MoneyTab.MORE, MoneyPage.CARDS))
    "SUPPORT_TICKET" -> Dest(Tab.SUPPORT)
    "TAXI_NEEDS_HELP", "READY_NO_TAXI" -> Dest(Tab.MORE, more = MoreItem.TAXI)
    else -> null
}

/** Where a tapped notification leads. An order that is running is on the home screen; a closed one is in the orders list. */
private fun openTarget(kind: String): Dest = destFor(kind) ?: when (kind) {
    "TICKET_NEW", "TICKET_MESSAGE", "RESTAURANT_MESSAGE", "RESTAURANT_CALL" -> Dest(Tab.SUPPORT)
    "ORDER_CLOSED" -> Dest(Tab.MORE, more = MoreItem.ORDERS)
    else -> Dest(Tab.ATTENTION)
}

/** The number on a tab's icon: open (not yet acknowledged) attention items that belong to it; for the chats, the customers who wait for an answer. */
private fun badgeFor(tab: Tab, state: WatchState): Int = when {
    tab == Tab.ATTENTION -> state.items.count { !it.acked }
    tab == Tab.SUPPORT && state.waitingTickets != null -> state.waitingTickets
    else -> state.items.count { !it.acked && destFor(it.kind)?.tab == tab }
}

private fun Tab.icon(selected: Boolean) = when (this) {
    Tab.ATTENTION -> if (selected) DsIcons.BellFilled else DsIcons.Bell
    Tab.MONEY -> DsIcons.Wallet
    Tab.SUPPORT -> if (selected) DsIcons.ChatBubbleFilled else DsIcons.ChatBubble
    Tab.MORE -> DsIcons.Menu
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(readiness: Readiness, onReadinessChanged: () -> Unit) {
    val app = AdminApp.instance
    val context = androidx.compose.ui.platform.LocalContext.current
    val state by app.watcher.state.collectAsStateWithLifecycle()
    val duty by app.session.duty.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableStateOf(Tab.ATTENTION) }
    val moneyNav = rememberMoneyNav()
    var more by rememberSaveable { mutableStateOf<MoreItem?>(null) }
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var busyKey by remember { mutableStateOf<String?>(null) }
    var chat by remember { mutableStateOf<ChatTarget?>(null) }
    var moreFromHome by rememberSaveable { mutableStateOf(false) } // a "Yana" screen opened from Diqqat goes back there, not to the list
    var courierSettings by rememberSaveable { mutableStateOf(false) } // "Kuryerlar" was opened by the home button: it starts on its settings
    var ordersSearch by rememberSaveable { mutableStateOf(false) }
    var ticket by rememberSaveable { mutableStateOf<String?>(null) } // the conversation open in "Murojaatlar"
    var ticketSearch by rememberSaveable { mutableStateOf<String?>(null) } // null = the search box is closed
    val badges = remember(state.items, state.waitingTickets) { Tab.values().associateWith { badgeFor(it, state) } }

    // Opening the app empties the notification shade, and while it is on screen new messages do not stay there.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val watch = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_START) { app.notifier.onScreen = true; app.notifier.clearMessages() }
            if (e == Lifecycle.Event.ON_STOP) app.notifier.onScreen = false
        }
        lifecycle.addObserver(watch)
        onDispose { lifecycle.removeObserver(watch); app.notifier.onScreen = false }
    }

    fun say(message: String) { scope.launch { snack.showSnackbar(message) } }

    fun go(dest: Dest) {
        moreFromHome = tab == Tab.ATTENTION && dest.more != null
        tab = dest.tab
        dest.money?.let { moneyNav.go(it) }
        more = dest.more
        courierSettings = dest.courierSettings
        if (dest.tab == Tab.SUPPORT) { ticket = dest.ticket; ticketSearch = null }
    }

    val openRequest by app.openRequest.collectAsStateWithLifecycle()
    LaunchedEffect(openRequest) {
        val asked = openRequest ?: return@LaunchedEffect
        app.openRequest.value = null
        chat = null
        go(openTarget(asked.kind).let { if (it.tab == Tab.SUPPORT) it.copy(ticket = asked.ticketId) else it })
    }

    /** Quiets every given item; a refusal is shown and stops the rest (the watcher reloads the list anyway). */
    fun ack(keys: List<String>, minutes: Int) {
        if (busyKey != null || keys.isEmpty()) return
        busyKey = keys.first()
        scope.launch {
            var refusal: String? = null
            for (key in keys) {
                busyKey = key
                refusal = app.watcher.ack(key, minutes)
                if (refusal != null) break
            }
            busyKey = null
            refusal?.let { snack.showSnackbar(it) }
        }
    }

    fun resolve(keys: List<String>) {
        if (busyKey != null || keys.isEmpty()) return
        busyKey = keys.first()
        scope.launch {
            var refusal: String? = null
            for (key in keys) {
                busyKey = key
                refusal = app.watcher.resolve(key) ?: refusal
            }
            busyKey = null
            snack.showSnackbar(refusal ?: "Hal qilindi. Röyxatdan olib taşlandi.")
        }
    }

    fun closeMore() {
        more = null
        if (moreFromHome) { moreFromHome = false; tab = Tab.ATTENTION }
    }

    val problemActions = ProblemActions(
        fetchedAtMs = state.fetchedAtMs, busyKey = busyKey,
        onCall = { keys, phone -> dial(context, phone); ack(keys, 15) }, // calling the restaurant counts as "I am on it"
        onQuiet = { ack(it, 15) },
        onResolve = { resolve(it) },
        openLabel = { destFor(it)?.label },
        onOpen = { kind -> destFor(kind)?.let { go(it) } },
        onMessage = { say(it) },
    )

    // Back: close an opened "Yana" screen first, then return to the home tab; only from there does back leave the app.
    BackHandler(enabled = tab == Tab.MORE && more != null) { closeMore() }
    BackHandler(enabled = tab != Tab.ATTENTION && !(tab == Tab.MORE && more != null)) { tab = Tab.ATTENTION }

    val openedMore = if (tab == Tab.MORE) more else null
    val openedMoney = if (tab == Tab.MONEY) moneyNav.top else null
    // The handler declared last wins: the chat closes first, then the search field of the orders list.
    BackHandler(enabled = openedMore == MoreItem.ORDERS && ordersSearch) { ordersSearch = false }
    BackHandler(enabled = tab == Tab.SUPPORT && ticketSearch != null) { ticketSearch = null }
    BackHandler(enabled = tab == Tab.SUPPORT && ticket != null) { ticket = null }
    BackHandler(enabled = chat != null) { chat = null }
    val inChat = chat != null || (tab == Tab.SUPPORT && ticket != null) // a conversation takes the whole screen
    val searching = tab == Tab.SUPPORT && ticketSearch != null

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            if (!inChat) TopAppBar(
                title = {
                    if (searching) BarSearchField(ticketSearch.orEmpty()) { ticketSearch = it }
                    else if (tab == Tab.ATTENTION) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Image(painterResource(R.drawable.ic_admin_logo_royal), contentDescription = null, modifier = Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)))
                            Text(Tab.ATTENTION.title, maxLines = 1)
                        }
                    } else Text(openedMore?.label ?: openedMoney?.title ?: tab.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                },
                navigationIcon = {
                    if (searching) BarIcon(DsIcons.Back, "Qidiruvni yopiş", { ticketSearch = null })
                    else if (openedMore != null || openedMoney != null) IconButton(onClick = { if (openedMoney != null) moneyNav.back() else closeMore() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Orqaga") }
                },
                actions = {
                    if (tab == Tab.ATTENTION) ConnectionPill(state, duty)
                    if (tab == Tab.SUPPORT && !searching) BarIcon(DsIcons.Search, "Qidiruv", { ticketSearch = "" })
                    if (searching && !ticketSearch.isNullOrEmpty()) BarIcon(DsIcons.Close, "Tozalaş", { ticketSearch = "" })
                    if (openedMoney != null) MoneyBarActions(openedMoney, onAdd = { moneyNav.addingCard = true })
                    if (openedMore == MoreItem.ORDERS) OrdersBarActions(ordersSearch, { ordersSearch = !ordersSearch })
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface, titleContentColor = MaterialTheme.colorScheme.onSurface, navigationIconContentColor = MaterialTheme.colorScheme.onSurface),
            )
        },
        snackbarHost = { SnackbarHost(snack) },
        bottomBar = {
            if (!inChat) NavigationBar(Modifier.height(64.dp), containerColor = MaterialTheme.colorScheme.surface) {
                Tab.values().forEach { t ->
                    NavigationBarItem(
                        selected = tab == t,
                        onClick = { moreFromHome = false; ticketSearch = null; if (t == Tab.MORE && tab == Tab.MORE) more = null; if (t == Tab.MONEY && tab == Tab.MONEY) moneyNav.home(); tab = t },
                        icon = {
                            val count = badges[t] ?: 0
                            BadgedBox(badge = { if (count > 0) Badge { Text(count.toString()) } }) { Icon(t.icon(tab == t), contentDescription = t.label, modifier = Modifier.size(25.dp)) }
                        },
                        colors = NavigationBarItemDefaults.colors(
                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                            selectedIconColor = MaterialTheme.colorScheme.primary,
                        ),
                    )
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            val talk = chat
            if (talk != null) OrderChat(talk, onBack = { chat = null }, onMessage = { say(it) })
            else when (tab) {
                Tab.ATTENTION -> AttentionHome(
                    state = state, duty = duty, readiness = readiness, busyKey = busyKey, actions = problemActions,
                    onFix = { go(Dest(Tab.MORE, more = MoreItem.SETTINGS)) },
                    onRefresh = { app.watcher.refreshNow() },
                    onSilence = { app.watcher.silence() },
                    onAck = { key, minutes -> ack(listOf(key), minutes) },
                    onChat = { chat = ChatTarget.of(it) },
                    onGo = { go(it) },
                    onMessage = { say(it) },
                )
                Tab.MONEY -> MoneyScreen(moneyNav, cardWaiting = state.items.any { it.kind == "CARD_PENDING" }, onChat = { chat = it }, onMessage = { say(it) })
                Tab.SUPPORT -> SupportPane(openId = ticket, onOpen = { ticket = it }, query = ticketSearch.orEmpty(), onMessage = { say(it) })
                Tab.MORE -> when (more) {
                    null -> MoreList(readiness, state.items, onOpen = { courierSettings = false; more = it })
                    MoreItem.ORDERS -> OrdersHistoryPane(
                        searchOpen = ordersSearch, state = state, actions = problemActions,
                        onChat = { chat = ChatTarget.of(it) }, onMessage = { say(it) },
                    )
                    MoreItem.REPORTS -> ReportsPane(onMessage = { say(it) })
                    MoreItem.RESTAURANTS -> RestaurantsPane(onChat = { id, name -> go(Dest(Tab.SUPPORT, ticket = "$NEW_RESTAURANT_CHAT$id|$name")) }, onMessage = { say(it) })
                    MoreItem.COURIERS -> CouriersPane(openSettings = courierSettings, onMessage = { say(it) })
                    MoreItem.TAXI -> TaxiPane(onMessage = { say(it) })
                    MoreItem.CUSTOMERS -> CustomersPane(onMessage = { say(it) })
                    MoreItem.PROMO -> PromoPane(onMessage = { say(it) })
                    MoreItem.LANDMARKS -> LandmarksPane(onMessage = { say(it) })
                    MoreItem.PLATFORM -> PlatformPane(onMessage = { say(it) })
                    MoreItem.SETTINGS -> SettingsTab(readiness, duty, onReadinessChanged, onMessage = { say(it) })
                }
            }
        }
    }
}

/** The button on the right of an opened "Pul" screen: call the restaurant, or add a platform card. */
@Composable
private fun MoneyBarActions(route: MoneyRoute, onAdd: () -> Unit) {
    val context = LocalContext.current
    if (dialable(route.phone).isNotEmpty()) IconButton(onClick = { dial(context, route.phone) }) { Icon(Icons.Filled.Call, contentDescription = "Restoranga qönğiroq", tint = MaterialTheme.colorScheme.primary) }
    if (route.page == MoneyPage.CARDS) IconButton(onClick = onAdd) { Icon(Icons.Filled.Add, contentDescription = "Platforma kartasi qöşiş", tint = MaterialTheme.colorScheme.primary) }
}

// ---- Yana ------------------------------------------------------------------------------------------------------------------------------

@Composable
private fun MoreList(readiness: Readiness, items: List<AttentionItem>, onOpen: (MoreItem) -> Unit) {
    val waitingByMore = remember(items) { MoreItem.values().associateWith { m -> items.count { !it.acked && destFor(it.kind)?.more == m } } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
            Column {
                MoreItem.values().forEachIndexed { i, m ->
                    if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                    val waiting = waitingByMore[m] ?: 0
                    ListRow(
                        title = m.label, subtitle = m.hint, leading = m.icon(), onClick = { onOpen(m) },
                        trailing = when {
                            waiting > 0 -> ({ StatusChip("$waiting ta kutyapti", Tone.URGENT) })
                            m == MoreItem.SETTINGS && !readiness.allGood -> ({ StatusChip("Tuzatiş kerak", Tone.WARN) })
                            else -> null
                        },
                    )
                }
            }
        }
    }
}

// ---- Diqqat (home) ---------------------------------------------------------------------------------------------------------------------

/** Re-read every second while [active] and the screen is visible: the waiting times keep counting between two polls. */
@Composable
internal fun rememberTicker(active: Boolean): Long {
    val lifecycleOwner = LocalLifecycleOwner.current
    val nowMs by produceState(SystemClock.elapsedRealtime(), active, lifecycleOwner) {
        if (!active) return@produceState
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (isActive) {
                value = SystemClock.elapsedRealtime()
                delay(1000)
            }
        }
    }
    return nowMs
}

@Composable
private fun AttentionHome(
    state: WatchState,
    duty: Boolean,
    readiness: Readiness,
    busyKey: String?,
    actions: ProblemActions,
    onFix: () -> Unit,
    onRefresh: () -> Unit,
    onSilence: () -> Unit,
    onAck: (key: String, minutes: Int) -> Unit,
    onChat: (TodayOrderDto) -> Unit,
    onGo: (Dest) -> Unit,
    onMessage: (String) -> Unit,
) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var today by remember { mutableStateOf(app.cache.today) }
    var todayFailed by remember { mutableStateOf(false) }
    var openRows by remember { mutableStateOf(setOf<String>()) }
    var healthOpen by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    val update = rememberUpdateUi(app.updater, UpdateTexts.UZ_NEW, hold = false)

    suspend fun loadToday(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.today()) {
                is ApiResult.Ok -> { today = r.data; app.cache.today = r.data; todayFailed = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> todayFailed = true
            }
        }
    }

    // The orders are the screen now, so they refresh faster than the numbers did; a new problem (polled every 5 s) reloads them at once.
    LifecyclePollEffect(intervalMs = 15_000) { loadToday() }
    val problemKeys = remember(state.items) { state.items.map { it.key }.toSet() }
    LaunchedEffect(problemKeys) { if (today != null) loadToday(force = true) }

    val nowMs = rememberTicker(remember(state.items) { state.items.any { it.ageSeconds != null } })
    val active = remember(today) { today?.active ?: today?.list.orEmpty().filter { it.stage == "IN_PROGRESS" } }
    val merged = remember(active, state.items) { mergeAttention(active, state.items) }
    val running = remember(active, merged) { urgentFirst(active, merged) }
    val finished = remember(today) { today?.list.orEmpty().filter { it.stage != "IN_PROGRESS" } }
    fun toggle(key: String) { openRows = if (key in openRows) openRows - key else openRows + key }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                onRefresh()
                scope.launch { try { loadToday(force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // "Ulangan" is a pill in the app bar; only what is wrong takes a line of the screen.
            update?.let { u -> item(key = "update", contentType = "update") { UpdateCard(u, app.updater) } }
            if (state.offline) item(contentType = "status") { Notice("Ulaniş yöq — yangi holatlar kelmayapti", Tone.URGENT) }
            if (!duty) item(contentType = "status") { Notice("Navbatçilik öçirilgan: signal çalinmaydi", Tone.WARN) }
            if (!readiness.allGood) item(contentType = "readiness") { ReadinessNotice(readiness, onFix) }

            today?.surge?.let { s -> item(key = "surge", contentType = "surge") { SurgeReminder(s, onChanged = { scope.launch { loadToday(force = true) } }, onMessage = onMessage) } }
            item(contentType = "today") { TodayGrid(today, todayFailed, onGo) }
            item(contentType = "courier_link") {
                StripRow("Kuryer sozlamalari", Icons.Filled.DeliveryDining, onClick = { onGo(Dest(Tab.MORE, more = MoreItem.COURIERS, courierSettings = true)) })
            }
            item(contentType = "reports_link") {
                StripRow("Hisobotlar va statistika", Icons.Filled.BarChart, onClick = { onGo(Dest(Tab.MORE, more = MoreItem.REPORTS)) })
            }
            today?.serverHealth?.takeIf { it.status != "OK" }?.let { h ->
                item(key = "health", contentType = "health") { ServerHealth(h, healthOpen) { healthOpen = !healthOpen } }
            }

            // Problems that are not about a running order: a thin row each. One that rings right now is shown in full, with every button.
            items(merged.rest, key = { it.key }, contentType = { "attention" }) { item ->
                val dest = destFor(item.kind)
                val ringing = state.ringing && item.key in state.waiting
                if (ringing || item.key in openRows) {
                    AttentionCard(
                        item = item, fetchedAtMs = state.fetchedAtMs, ringing = ringing, busy = busyKey == item.key,
                        onCall = { actions.onCall(listOf(item.key), it) },
                        onAck = { onAck(item.key, it) },
                        onResolve = { actions.onResolve(listOf(item.key)) },
                        onSilence = onSilence,
                        openLabel = dest?.let { "${it.label}ni oçiş" },
                        onOpen = { dest?.let { onGo(if (it.tab == Tab.SUPPORT) it.copy(ticket = ticketOf(item)) else it) } },
                        nowMs = nowMs,
                        onCollapse = if (ringing) null else ({ toggle(item.key) }),
                    )
                } else {
                    StripRow(
                        text = item.title + (item.restaurant?.let { " · ${it.name}" } ?: item.orderCode?.let { " · #$it" } ?: ""),
                        icon = if (item.acked) Icons.Filled.NotificationsOff else attentionIcon(item.kind),
                        tone = if (item.acked) Tone.NEUTRAL else if (item.severity == Severity.CRITICAL) Tone.URGENT else Tone.WARN,
                        trailing = Icons.Filled.ExpandMore,
                        onClick = { toggle(item.key) },
                    )
                }
            }

            item(contentType = "header") { SectionHeader("Faol buyurtmalar") { AllLink { onGo(Dest(Tab.MORE, more = MoreItem.ORDERS)) } } }
            if (today == null) item(contentType = "placeholder") { if (!todayFailed) LoadingSkeleton(cards = 2) }
            else if (running.isEmpty()) item(contentType = "empty") {
                EmptyState(
                    title = "Hozir faol buyurtma yöq",
                    hint = "Yangi buyurtma tuşsa, şu yerda körinadi." + if (duty) " Biror narsa osilib qolsa, telefon signal beradi." else "",
                )
            }
            items(running, key = { "order-${it.code}" }, contentType = { "order" }) { o -> OrderCard(o, merged.of(o), actions, nowMs, onChat, onManaged = { scope.launch { loadToday(force = true) } }) }

            if (finished.isNotEmpty()) {
                item(contentType = "header") { SectionHeader("Yakunlangan") { AllLink { onGo(Dest(Tab.MORE, more = MoreItem.ORDERS)) } } }
                items(finished.take(HOME_FINISHED), key = { "done-${it.code}" }, contentType = { "done" }) { o ->
                    if (o.code in openRows) OrderCard(o, emptyList(), actions, nowMs, onChat, onToggle = { toggle(o.code) }, onManaged = { scope.launch { loadToday(force = true) } })
                    else FinishedRow(o) { toggle(o.code) }
                }
            }
            today?.serverHealth?.takeIf { it.status == "OK" }?.let { h ->
                item(key = "health", contentType = "health") { ServerHealth(h, healthOpen) { healthOpen = !healthOpen } }
            }
        }
    }
}

private const val HOME_FINISHED = 5

private fun attentionIcon(kind: String) = when (kind) {
    "SUPPORT_TICKET" -> Icons.Filled.SupportAgent
    "CARD_PENDING", "CARD_TURN_MID", "CARD_TURN_HIGH" -> Icons.Filled.CreditCard
    KIND_OFFLINE -> Icons.Filled.WifiOff
    "TAXI_NEEDS_HELP", "READY_NO_TAXI" -> Icons.Filled.LocalTaxi
    else -> Icons.Filled.AccountBalanceWallet
}

@Composable
private fun AllLink(onClick: () -> Unit) {
    TextButton(onClick = onClick) {
        Text("Hammasi", style = MaterialTheme.typography.labelLarge)
        Icon(Icons.Filled.ChevronRight, contentDescription = null, modifier = Modifier.size(18.dp))
    }
}

/** The four numbers of the day. Same small size for all of them; "Tuşum" is the money of delivered orders only (owner decision 2026-12-12). */
@Composable
private fun TodayGrid(today: TodayDto?, failed: Boolean, onGo: (Dest) -> Unit) {
    if (today == null) {
        if (failed) Notice("Bugungi raqamlarni yuklab bölmadi. Ulanişni tekşiring.", Tone.WARN) else LoadingSkeleton(cards = 1)
        return
    }
    val o = today.orders
    val due = today.commissionDue
    fun sum(v: Long) = somText(v).removeSuffix(" söm")
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (failed) Notice("Raqamlar eskirgan bölişi mumkin: ulaniş yöq.", Tone.WARN)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CompactTile(
                Icons.Filled.ShoppingBag, "Buyurtmalar", (o.accepted ?: (o.delivered + o.inProgress)).toString(), Modifier.weight(1f),
                hint = "${o.delivered} tasi yetkazildi", onClick = { onGo(Dest(Tab.MORE, more = MoreItem.ORDERS)) },
            )
            CompactTile(
                Icons.Filled.AccountBalanceWallet, "Tuşum", sum(today.revenueSom), Modifier.weight(1f), unit = "söm",
                onClick = { onGo(Dest(Tab.MONEY, money = MoneyTarget(MoneyTab.TO_PAY, MoneyPage.HISTORY))) },
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CompactTile(
                Icons.Filled.CreditCard, "Komissiya qarzi", sum(due.amountSom), Modifier.weight(1f), unit = "söm",
                tone = if (due.amountSom > 0) Tone.WARN else Tone.NEUTRAL, onClick = { onGo(Dest(Tab.MONEY, money = MoneyTarget(MoneyTab.TO_GET))) },
            )
            CompactTile(
                Icons.Filled.SupportAgent, "Oçiq murojaat", today.openTickets.toString(), Modifier.weight(1f),
                tone = if (today.openTickets > 0) Tone.INFO else Tone.NEUTRAL, onClick = { onGo(Dest(Tab.SUPPORT)) },
            )
        }
    }
}

/** The connection in the app bar, always in sight and small. */
@Composable
private fun ConnectionPill(state: WatchState, duty: Boolean) {
    val (text, tone) = when {
        state.offline -> "Ulaniş yöq" to Tone.URGENT
        !duty -> "Navbat öçiq" to Tone.WARN
        state.quietActive -> "Jim soat" to Tone.NEUTRAL
        !state.loaded -> "Ulanmoqda" to Tone.NEUTRAL
        else -> "Ulangan" to Tone.OK
    }
    StatusChip(text, tone, Modifier.padding(end = 16.dp))
}

/** One line of the server's morning report; a tap opens the whole card. */
@Composable
private fun ServerHealth(h: ServerHealthDto, open: Boolean, onToggle: () -> Unit) {
    val (word, tone) = when (h.status) {
        "CRITICAL" -> "xavfli" to Tone.URGENT
        "WARN" -> "diqqat" to Tone.WARN
        else -> "yaxşi" to Tone.NEUTRAL
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        StripRow(
            "Server: $word", Icons.Filled.Dns, onToggle, tone = tone, trailingText = "RAM ${h.ram.usedPct}% · disk ${h.disk.usedPct}%",
            trailing = if (open) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
        )
        if (open) ServerHealthCard(h)
    }
}

@Composable
private fun ReadinessNotice(r: Readiness, onFix: () -> Unit) {
    val problems = listOfNotNull(
        if (!r.notifications) "bildirişnomalar öçirilgan" else null,
        if (r.notifications && !r.popups) "xabarlar tepadan ovoz bilan tuşmaydi" else null,
        if (!r.volume) "signal ovozi past" else null,
        if (!r.battery) "batareya tejaş yoqilgan" else null,
        if (!r.fullScreen) "töliq ekran ruxsati yöq" else null,
    )
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Notice("Signal işonçli işlamasligi mumkin: " + problems.joinToString(", ") + ".", Tone.WARN)
        SecondaryButton("Tuzatiş", onFix)
    }
}

@Composable
private fun ServerHealthCard(h: ServerHealthDto) {
    val (label, tone) = when (h.status) {
        "CRITICAL" -> "Xavfli" to Tone.URGENT
        "WARN" -> "Diqqat" to Tone.WARN
        else -> "Yaxşi" to Tone.OK
    }
    val ramTone = when {
        h.ram.usedPct >= 90 -> Tone.URGENT
        h.ram.usedPct >= 80 -> Tone.WARN
        else -> Tone.NEUTRAL
    }
    val diskTone = when {
        h.disk.usedPct >= 85 -> Tone.URGENT
        h.disk.usedPct >= 75 -> Tone.WARN
        else -> Tone.NEUTRAL
    }
    val outageText = if (h.hadOutage) "${h.outageCount} marta (~${h.outageMinutes} daq)" else "Yöq"
    val outageTone = if (h.hadOutage) Tone.WARN else Tone.OK
    val uptimeText = if (h.uptimeHours >= 48.0) {
        "Işlaş vaqti: ${(h.uptimeHours / 24.0).toInt()} kun"
    } else {
        "Işlaş vaqti: ${String.format(java.util.Locale.US, "%.1f", h.uptimeHours)} soat"
    }
    val ramGbUsed = String.format(java.util.Locale.US, "%.1f", h.ram.usedMb / 1024.0)
    val ramGbTotal = String.format(java.util.Locale.US, "%.1f", h.ram.totalMb / 1024.0)
    val diskGbUsed = String.format(java.util.Locale.US, "%.1f", h.disk.usedGb)
    val diskGbTotal = String.format(java.util.Locale.US, "%.0f", h.disk.totalGb)

    AdminCard(highlight = if (h.status == "CRITICAL") Tone.URGENT else null) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            StatusChip(label, tone)
            val stamp = stampOf(h.reportedAt)
            if (stamp.isNotBlank()) {
                Text(stamp, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            MetricTile("RAM", "${h.ram.usedPct}%", Modifier.weight(1f), tone = ramTone, hint = "$ramGbUsed/$ramGbTotal GB")
            MetricTile("Xotira", "${h.disk.usedPct}%", Modifier.weight(1f), tone = diskTone, hint = "$diskGbUsed/$diskGbTotal GB")
        }
        MetricTile(
            "Uziliş (24 soat)",
            outageText,
            Modifier.fillMaxWidth(),
            tone = outageTone,
            hint = "${h.outageSummary} · $uptimeText",
        )
    }
}
