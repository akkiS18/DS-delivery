package com.dsdelivery.restaurant.ui.screens.main

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.EventSeat
import androidx.compose.material.icons.filled.Receipt
import androidx.compose.material.icons.filled.RestaurantMenu
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import com.dsdelivery.restaurant.ui.theme.BrandMint
import com.dsdelivery.restaurant.ui.theme.BrandPrimary

enum class MainTab(val title: String, val icon: ImageVector) {
    ORDERS("Buyurtmalar", Icons.Default.Receipt),
    RESERVATIONS("Bronlar", Icons.Default.EventSeat),
    MENU("Menyu", Icons.Default.RestaurantMenu),
    OPERATIONS("Sozlamalar", Icons.Default.Settings),
    /** Not in the bar: opened by tapping Sozlamalar three times quickly. */
    FINANCE("Moliya", Icons.Default.AccountBalance)
}

/** Three taps on Sozlamalar within this window open the hidden Moliya page. */
private const val FINANCE_TAP_WINDOW_MS = 900L

private const val RESERVATION_POLL_MS = 30_000L

/** The pages that open from Sozlamalar. */
private enum class SettingsPage { RATINGS, MISSED, PRINTER }

@Composable
fun MainScreen(
    chats: ChatCenter,
    onOpenContact: () -> Unit,
    onOpenChat: (chatId: String) -> Unit,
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
        ratingsViewModel.refresh()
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
    BackHandler(enabled = selectedTab == MainTab.FINANCE || (selectedTab == MainTab.OPERATIONS && settingsPage != null)) {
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
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { chats.refresh(); delay(RESERVATION_POLL_MS) } }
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
            MainTab.RESERVATIONS -> reservationsViewModel.refresh(silent = true)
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

    Scaffold(
        bottomBar = {
            NavigationBar(
                containerColor = MaterialTheme.colorScheme.surface,
                tonalElevation = 8.dp
            ) {
                MainTab.entries.filter { it != MainTab.FINANCE }.forEach { tab ->
                    // The hidden Moliya page keeps Sozlamalar highlighted.
                    val isSelected = selectedTab == tab || (tab == MainTab.OPERATIONS && selectedTab == MainTab.FINANCE)
                    NavigationBarItem(
                        selected = isSelected,
                        onClick = {
                            if (tab == MainTab.OPERATIONS) {
                                val now = SystemClock.elapsedRealtime()
                                val recent = (settingsTaps + now).filter { now - it <= FINANCE_TAP_WINDOW_MS }
                                if (recent.size >= 3) {
                                    settingsTaps = emptyList()
                                    settingsPage = null
                                    selectedTab = MainTab.FINANCE
                                } else {
                                    settingsTaps = recent
                                    settingsPage = null
                                    selectedTab = MainTab.OPERATIONS
                                }
                            } else {
                                settingsTaps = emptyList()
                                selectedTab = tab
                            }
                        },
                        icon = {
                            val badge = when (tab) {
                                MainTab.ORDERS -> ordersState.newOrdersCount + ordersState.attentionOrdersCount
                                MainTab.RESERVATIONS -> reservationsState.unseenCount + reservationsState.awaitingCount
                                else -> 0
                            }
                            if (badge > 0) {
                                BadgedBox(badge = { Badge { Text(badge.toString()) } }) {
                                    Icon(imageVector = tab.icon, contentDescription = tab.title)
                                }
                            } else {
                                Icon(imageVector = tab.icon, contentDescription = tab.title)
                            }
                        },
                        label = {
                            Text(
                                text = tab.title,
                                fontSize = 13.sp,
                                maxLines = 1,
                                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal
                            )
                        },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = BrandPrimary,
                            selectedTextColor = BrandPrimary,
                            indicatorColor = BrandMint.copy(alpha = 0.4f),
                            unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                            unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    )
                }
            }
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        modifier = modifier
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = innerPadding.calculateBottomPadding())
        ) {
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
                        onOpenBackgroundSettings = { settingsPage = null; selectedTab = MainTab.OPERATIONS },
                        isPaused = operationsState.isPaused,
                        timedPause = operationsState.timedPause,
                        pauseBusy = operationsState.pauseBusy,
                        pauseActions = remember(operationsViewModel) { PauseActions(operationsViewModel::pause, operationsViewModel::extendPause, operationsViewModel::resume) },
                        shortageAnswers = shortageAnswers,
                        onAnswerSeen = alarm.watcher::markAnswerSeen,
                        printerNotice = { PrintFailureStrip((context.applicationContext as RestaurantApp).printer) },
                        chatUnread = chatUnread,
                        newestChat = chatList.firstOrNull { it.unread > 0 },
                        onOpenContact = onOpenContact,
                        onOpenChat = onOpenChat,
                        historyLockedContent = { HistoryCodeGate(viewModel = financeViewModel, onOpened = ordersViewModel::onHistoryUnlocked) }
                    )
                }
                MainTab.RESERVATIONS -> {
                    ReservationsScreen(viewModel = reservationsViewModel)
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
                    FinanceScreen(
                        viewModel = financeViewModel
                    )
                }
                MainTab.OPERATIONS -> {
                    if (settingsPage == SettingsPage.MISSED) {
                        MissedOrdersScreen(repository = (context.applicationContext as RestaurantApp).repository, onBack = { settingsPage = null })
                    } else if (settingsPage == SettingsPage.PRINTER) {
                        PrinterScreen(printer = (context.applicationContext as RestaurantApp).printer, onBack = { settingsPage = null })
                    } else if (settingsPage == SettingsPage.RATINGS) {
                        RatingsScreen(viewModel = ratingsViewModel, onBack = { settingsPage = null })
                    } else {
                        OperationsScreen(
                            viewModel = operationsViewModel,
                            reservationsViewModel = reservationsViewModel,
                            onLoggedOut = onLoggedOut,
                            chatUnread = chatUnread,
                            onOpenContact = onOpenContact,
                            onOpenRatings = { ratingsViewModel.refresh(); settingsPage = SettingsPage.RATINGS },
                            onOpenMissed = { settingsPage = SettingsPage.MISSED },
                            onOpenPrinter = { settingsPage = SettingsPage.PRINTER },
                            onOpenFinance = { settingsPage = null; selectedTab = MainTab.FINANCE }
                        )
                    }
                }
            }
        }
    }
}
