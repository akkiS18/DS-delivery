package com.dsdelivery.restaurant.ui.screens.main

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.HorizontalDivider
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.dsdelivery.restaurant.ui.components.CountBadge
import com.dsdelivery.restaurant.ui.screens.chat.ChatsScreen
import com.dsdelivery.restaurant.ui.screens.chat.ContactViewModel
import com.dsdelivery.restaurant.ui.screens.chat.ReviewsSeen
import com.dsdelivery.restaurant.ui.theme.InkSoft
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Scaffold
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.repeatOnLifecycle
import androidx.compose.ui.platform.LocalLifecycleOwner
import kotlinx.coroutines.delay
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import com.dsdelivery.restaurant.RestaurantApp
import com.dsdelivery.restaurant.data.alarm.BackgroundReadiness
import com.dsdelivery.restaurant.ui.screens.orders.PauseActions
import com.dsdelivery.restaurant.data.notify.NewOrderNotifier
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.dsdelivery.restaurant.data.chat.ChatCenter
import com.dsdelivery.restaurant.ui.screens.finance.FinanceScreen
import com.dsdelivery.restaurant.ui.screens.finance.HistoryCodeGate
import com.dsdelivery.restaurant.ui.screens.finance.FinanceViewModel
import com.dsdelivery.restaurant.ui.screens.operations.OperationsScreen
import com.dsdelivery.restaurant.ui.screens.missed.MissedOrdersScreen
import com.dsdelivery.restaurant.ui.screens.printer.PrintFailureStrip
import com.dsdelivery.restaurant.ui.screens.printer.PrinterScreen
import com.dsdelivery.restaurant.ui.screens.ratings.RatingsScreen
import com.dsdelivery.restaurant.ui.screens.ratings.RatingsViewModel
import com.dsdelivery.restaurant.ui.screens.reservations.ReservationsScreen
import com.dsdelivery.restaurant.ui.screens.reservations.ReservationsViewModel
import com.dsdelivery.restaurant.ui.screens.operations.OperationsViewModel
import com.dsdelivery.restaurant.ui.screens.orders.OrdersScreen
import com.dsdelivery.restaurant.ui.screens.orders.OrdersViewModel
import com.dsdelivery.restaurant.ui.screens.products.ProductManagementScreen
import com.dsdelivery.restaurant.ui.screens.products.ProductManagementViewModel
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.update.UpdateTexts
import com.dsdelivery.update.rememberUpdateUi

/** The bottom bar shows icons only (owner 2026-12-23); [title] is what a screen reader says. */
enum class MainTab(val title: String, val icon: ImageVector) {
    ORDERS("Buyurtmalar", Icons.AutoMirrored.Outlined.ReceiptLong),
    CHATS("Chatlar", Icons.AutoMirrored.Outlined.Chat),
    MENU("Menyu", Icons.Outlined.Restaurant),
    OPERATIONS("Sozlamalar", Icons.Outlined.Settings),
    /** Not in the bar: opened from Sozlamalar, or by tapping its icon three times quickly. */
    FINANCE("Moliya", Icons.Outlined.Settings)
}

/** Three taps on Sozlamalar within this window open the hidden Moliya page. */
private const val FINANCE_TAP_WINDOW_MS = 900L

private const val RESERVATION_POLL_MS = 30_000L

/** The new reviews are looked for every this many conversation polls (5 minutes). */
private const val REVIEWS_EVERY = 10

/** The pages that open over a tab: all from Sozlamalar, RATINGS also from Chatlar. */
enum class SettingsPage { RESERVATIONS, HOURS, BELL, RATINGS, MISSED, PRINTER }

@Composable
fun MainScreen(
    chats: ChatCenter,
    restaurantSlug: String,
    contactViewModel: ContactViewModel,
    /** null = a new conversation with DS. */
    onOpenChat: (chatId: String?) -> Unit,
    ordersViewModel: OrdersViewModel,
    productManagementViewModel: ProductManagementViewModel,
    financeViewModel: FinanceViewModel,
    ratingsViewModel: RatingsViewModel,
    reservationsViewModel: ReservationsViewModel,
    operationsViewModel: OperationsViewModel,
    onNavigateToOrderDetail: (orderId: String) -> Unit,
    onNavigateToCreateProduct: () -> Unit,
    onNavigateToEditProduct: (productId: String) -> Unit,
    onLoggedOut: () -> Unit,
    modifier: Modifier = Modifier
) {
    var selectedTab by rememberSaveable { mutableStateOf(MainTab.ORDERS) }
    // Baholar and the other pages of Sozlamalar: a sub-screen with a back arrow, null = the settings list itself.
    var settingsPage by rememberSaveable { mutableStateOf<SettingsPage?>(null) }
    var settingsTaps by remember { mutableStateOf(emptyList<Long>()) }
    val ordersState by ordersViewModel.uiState.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val context = LocalContext.current
    val notifier = remember { NewOrderNotifier(context.applicationContext) }
    // The kitchen bell (background service) already announces new orders; the one-off system notification is only the fallback when it is off.
    val alarm = remember { (context.applicationContext as RestaurantApp).alarm }
    val bellOn by alarm.settings.enabled.collectAsState()
    val bellRinging by alarm.watcher.ringing.collectAsState()
    val bellHeldByCall by alarm.watcher.heldByCall.collectAsState()
    var readiness by remember { mutableStateOf(BackgroundReadiness.read(context)) }
    val operationsState by operationsViewModel.uiState.collectAsState()
    val reservationsState by reservationsViewModel.uiState.collectAsState()

    // Anything that changed while the app was away (a card the administrator approved, a new order, the menu on another phone) shows up
    // as soon as the app is opened again or a tab is selected; no need to close the app.
    var firstResume by remember { mutableStateOf(true) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        readiness = BackgroundReadiness.read(context)
        if (firstResume) { firstResume = false; return@LifecycleEventEffect }
        ordersViewModel.loadOrders(silent = true)
        productManagementViewModel.loadData(silent = true)
        if (selectedTab == MainTab.FINANCE) financeViewModel.refresh()
        ratingsViewModel.refresh(silent = true)
        reservationsViewModel.refresh(silent = true)
        operationsViewModel.loadOperations()
        operationsViewModel.loadCards()
    }

    // The money screens close whenever the app goes to the background (owner decision 2026-11-05: behind a 4-digit code, cashiers must not see them).
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { financeViewModel.lock(); ordersViewModel.relockHistory() }

    // Tarix closed again (swiped away, tab left, app hidden, or the server said 423): the shared code pad starts from the beginning and the
    // server window is shut. Not while Moliya itself is on screen: there the code was just asked for.
    LaunchedEffect(ordersState.historyLocked) {
        if (ordersState.historyLocked && selectedTab != MainTab.FINANCE) financeViewModel.lock()
    }

    // Back from the hidden Moliya page or from Baholar goes to Sozlamalar.
    BackHandler(enabled = selectedTab == MainTab.FINANCE || ((selectedTab == MainTab.OPERATIONS || selectedTab == MainTab.CHATS) && settingsPage != null)) {
        if (selectedTab == MainTab.FINANCE) selectedTab = MainTab.OPERATIONS else settingsPage = null
    }

    // A paid reservation shows up on the tab badge within half a minute while the app is open (the background bell covers the app being closed).
    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(RESERVATION_POLL_MS)
                reservationsViewModel.refresh(silent = true)
            }
        }
    }
    val chatList by chats.chats.collectAsState()
    val chatUnread = chatList.sumOf { it.unread }
    val shortageAnswers by alarm.watcher.answers.collectAsState()
    val ratingsState by ratingsViewModel.uiState.collectAsState()
    val reviews = ratingsState.report?.recent.orEmpty()
    val reviewsSeen = remember(restaurantSlug) { ReviewsSeen(context, restaurantSlug) }
    val unreadReviews = reviewsSeen.unread(reviews)
    val openReviews = { ratingsViewModel.refresh(); settingsPage = SettingsPage.RATINGS }
    // The reviews are on screen: they stop counting as new.
    LaunchedEffect(settingsPage, reviews) { if (settingsPage == SettingsPage.RATINGS) reviewsSeen.markSeen(reviews) }
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var tick = 0
            while (true) {
                chats.refresh()
                delay(RESERVATION_POLL_MS)
                if (++tick % REVIEWS_EVERY == 0) ratingsViewModel.refresh(silent = true)
            }
        }
    }
    var shownTab by remember { mutableStateOf(selectedTab) }
    LaunchedEffect(selectedTab) {
        if (shownTab == selectedTab) return@LaunchedEffect
        // Leaving Moliya hides the money again; the code is asked next time.
        if (shownTab == MainTab.FINANCE) financeViewModel.lock()
        // Leaving Buyurtmalar while Tarix is open closes it too (the code is asked next time).
        if (shownTab == MainTab.ORDERS) ordersViewModel.relockHistory()
        shownTab = selectedTab
        when (selectedTab) {
            MainTab.ORDERS -> ordersViewModel.loadOrders(silent = true)
            MainTab.CHATS -> ratingsViewModel.refresh(silent = true)
            MainTab.MENU -> productManagementViewModel.loadData(silent = true)
            MainTab.FINANCE -> financeViewModel.refresh()
            MainTab.OPERATIONS -> { operationsViewModel.loadOperations(); operationsViewModel.loadCards() }
        }
    }

    // A genuinely new order: one in-app message and (if allowed) one system notification, never repeated for the same id.
    LaunchedEffect(ordersViewModel) {
        ordersViewModel.newOrders.collect { fresh ->
            // A phone whose bell is on already rings and shows the red bar on top (audit B12): no third signal covering the buttons.
            if (!bellOn) {
                notifier.notifyNewOrders(fresh)
                val numbers = fresh.joinToString(", ") { it.orderNumberDisplay }
                snackbarHostState.showSnackbar("Yangi buyurtma: $numbers")
            }
        }
    }

    val menuState by productManagementViewModel.uiState.collectAsState()
    val photos = remember(menuState.products) { menuState.products.associate { it.name to it.imageUrl } }
    val photoOf: (String) -> String? = remember(photos) { { dish -> photos[dish] ?: photos[dish.replace(Regex(", [\\d,]+ k?g( \\([^)]*\\))?$"), " (1 kg)")] } } // "Banan, 500 g" is the menu's "Banan (1 kg)"

    Scaffold(
        bottomBar = {
            val reservationsNew = reservationsState.unseenCount + reservationsState.awaitingCount
            BottomBar(
                // The Moliya page keeps Sozlamalar lit.
                selected = if (selectedTab == MainTab.FINANCE) MainTab.OPERATIONS else selectedTab,
                badge = { tab ->
                    when (tab) {
                        MainTab.ORDERS -> ordersState.newOrdersCount + ordersState.attentionOrdersCount
                        MainTab.CHATS -> chatUnread + unreadReviews
                        MainTab.OPERATIONS -> reservationsNew
                        else -> 0
                    }
                },
                onSelect = { tab ->
                    settingsPage = null
                    if (tab == MainTab.OPERATIONS) {
                        val now = SystemClock.elapsedRealtime()
                        val recent = (settingsTaps + now).filter { now - it <= FINANCE_TAP_WINDOW_MS }
                        val hidden = recent.size >= 3
                        settingsTaps = if (hidden) emptyList() else recent
                        selectedTab = if (hidden) MainTab.FINANCE else MainTab.OPERATIONS
                    } else {
                        settingsTaps = emptyList()
                        selectedTab = tab
                    }
                }
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        modifier = modifier
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = innerPadding.calculateBottomPadding())
        ) {
            val page = settingsPage?.takeIf { selectedTab == MainTab.OPERATIONS || selectedTab == MainTab.CHATS }
            val closePage = { settingsPage = null }
            when (selectedTab) {
                MainTab.ORDERS -> {
                    OrdersScreen(
                        viewModel = ordersViewModel,
                        onNavigateToOrderDetail = onNavigateToOrderDetail,
                        alarmRinging = bellRinging,
                        heldByCall = bellHeldByCall,
                        onSilence = alarm.watcher::silence,
                        dutyOff = !bellOn,
                        onDutyOn = { alarm.settings.setEnabled(true) },
                        backgroundWarning = bellOn && !readiness.allGood,
                        onOpenBackgroundSettings = { settingsPage = SettingsPage.BELL; selectedTab = MainTab.OPERATIONS },
                        isPaused = operationsState.isPaused,
                        timedPause = operationsState.timedPause,
                        pauseBusy = operationsState.pauseBusy,
                        pauseActions = remember(operationsViewModel) { PauseActions(operationsViewModel::pause, operationsViewModel::extendPause, operationsViewModel::resume) },
                        shortageAnswers = shortageAnswers,
                        onAnswerSeen = alarm.watcher::markAnswerSeen,
                        printerNotice = {
                            // Not while an order is ringing: the update closes the app for a moment.
                            rememberUpdateUi((context.applicationContext as RestaurantApp).updater, UpdateTexts.UZ, hold = bellRinging)?.let { UpdateStrip(it) }
                            PrintFailureStrip((context.applicationContext as RestaurantApp).printer)
                        },
                        photoOf = photoOf,
                        historyLockedContent = { HistoryCodeGate(viewModel = financeViewModel, onOpened = ordersViewModel::onHistoryUnlocked) }
                    )
                }
                MainTab.CHATS -> {
                    if (page == SettingsPage.RATINGS) RatingsScreen(viewModel = ratingsViewModel, onBack = closePage)
                    else ChatsScreen(viewModel = contactViewModel, center = chats, reviews = reviews, unreadReviews = unreadReviews, onOpenChat = onOpenChat, onOpenReviews = openReviews)
                }
                MainTab.MENU -> {
                    ProductManagementScreen(
                        viewModel = productManagementViewModel,
                        onNavigateBack = { selectedTab = MainTab.ORDERS },
                        onNavigateToCreateProduct = onNavigateToCreateProduct,
                        onNavigateToEditProduct = onNavigateToEditProduct,
                        onLoggedOut = onLoggedOut
                    )
                }
                MainTab.FINANCE -> {
                    FinanceScreen(viewModel = financeViewModel, onBack = { selectedTab = MainTab.OPERATIONS })
                }
                MainTab.OPERATIONS -> {
                    when (page) {
                        SettingsPage.MISSED -> MissedOrdersScreen(repository = (context.applicationContext as RestaurantApp).repository, onBack = closePage)
                        SettingsPage.PRINTER -> PrinterScreen(printer = (context.applicationContext as RestaurantApp).printer, onBack = closePage)
                        SettingsPage.RATINGS -> RatingsScreen(viewModel = ratingsViewModel, onBack = closePage)
                        SettingsPage.RESERVATIONS -> ReservationsScreen(viewModel = reservationsViewModel, onBack = closePage)
                        SettingsPage.HOURS, SettingsPage.BELL, null -> OperationsScreen(
                            viewModel = operationsViewModel,
                            page = page,
                            onOpenPage = { p ->
                                if (p == SettingsPage.RESERVATIONS) reservationsViewModel.refresh(silent = true)
                                if (p == SettingsPage.RATINGS) openReviews() else settingsPage = p
                            },
                            onClosePage = closePage,
                            onLoggedOut = onLoggedOut,
                            ringing = bellOn,
                            onRinging = { alarm.settings.setEnabled(it) },
                            backgroundWarning = bellOn && !readiness.allGood,
                            reservationsNew = reservationsState.unseenCount + reservationsState.awaitingCount,
                            rating = ratingsState.report?.takeIf { it.count > 0 }?.average,
                            onOpenFinance = { settingsPage = null; selectedTab = MainTab.FINANCE }
                        )
                    }
                }
            }
        }
    }
}

/** Four icons without words; the chosen one stands on a green pill. */
@Composable
private fun BottomBar(selected: MainTab, badge: (MainTab) -> Int, onSelect: (MainTab) -> Unit) {
    Column(modifier = Modifier.fillMaxWidth().background(Color.White).navigationBarsPadding()) {
        HorizontalDivider(color = Color(0xFFE6ECEA))
        Row(modifier = Modifier.fillMaxWidth().height(60.dp)) {
            MainTab.entries.filter { it != MainTab.FINANCE }.forEach { tab ->
                val on = tab == selected
                val count = badge(tab)
                Box(
                    modifier = Modifier.weight(1f).fillMaxHeight().selectable(selected = on, role = Role.Tab, onClick = { onSelect(tab) })
                        .semantics { contentDescription = tab.title + if (count > 0) ", $count ta yangi" else "" },
                    contentAlignment = Alignment.Center
                ) {
                    Box(modifier = Modifier.size(width = 60.dp, height = 40.dp).background(if (on) BrandPrimary else Color.Transparent, CircleShape), contentAlignment = Alignment.Center) {
                        Icon(tab.icon, contentDescription = null, tint = if (on) Color.White else InkSoft, modifier = Modifier.size(26.dp))
                        CountBadge(count, Modifier.align(Alignment.TopEnd).offset(x = (-4).dp, y = (-3).dp))
                    }
                }
            }
        }
    }
}
