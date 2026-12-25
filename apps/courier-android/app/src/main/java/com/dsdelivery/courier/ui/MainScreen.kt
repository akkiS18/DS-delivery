package com.dsdelivery.courier.ui

import android.content.Context
import android.os.PowerManager
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.DeliveryDining
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ZoomOutMap
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.R
import com.dsdelivery.courier.core.CourierEngine
import com.dsdelivery.courier.core.CourierUiState
import com.dsdelivery.courier.data.ApiResult
import com.dsdelivery.courier.data.DeliveryAction
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.service.DutyService
import kotlinx.coroutines.launch
import java.time.format.DateTimeFormatter

data class Readiness(
    val locationPermission: Boolean,
    val locationEnabled: Boolean,
    val notifications: Boolean,
    val battery: Boolean,
    val volume: Boolean,
    val fullScreen: Boolean,
) {
    val allGood: Boolean get() = locationPermission && locationEnabled && notifications && battery && volume && fullScreen

    companion object {
        fun read(context: Context): Readiness {
            val app = CourierApp.instance
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            return Readiness(
                locationPermission = app.location.hasPermission(),
                locationEnabled = app.location.isProviderEnabled(),
                notifications = app.notifier.canPost(),
                battery = pm.isIgnoringBatteryOptimizations(context.packageName),
                volume = app.alarm.volumeFraction() >= 0.5f,
                fullScreen = app.notifier.canFullScreen(),
            )
        }
    }
}

private enum class Tab {
    ORDERS,
    BALANCE,
    SETTINGS,
    ;

    fun label(s: CourierStrings): String = when (this) {
        ORDERS -> s.tabOrders
        BALANCE -> s.tabBalance
        SETTINGS -> s.tabSettings
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(
    readiness: Readiness,
    onAskLocationPermission: () -> Unit,
    onReadinessChanged: () -> Unit,
    onSignedOut: () -> Unit,
) {
    val app = CourierApp.instance
    val s = LocalStrings.current
    val context = LocalContext.current
    val state by app.engine.state.collectAsState()
    val account by app.session.account.collectAsState()
    val duty by app.session.duty.collectAsState()
    val liveFix by app.location.latest.collectAsState()
    var tab by remember { mutableStateOf(Tab.ORDERS) }
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var busyId by remember { mutableStateOf<String?>(null) }

    var selectedDeliveryId by remember { mutableStateOf<String?>(null) }
    var mapReady by remember { mutableStateOf(false) }
    var mapFailed by remember { mutableStateOf(false) }
    var mapReloadNonce by remember { mutableIntStateOf(0) }
    var routeStats by remember { mutableStateOf<RouteStats?>(null) }
    var mapFollowing by remember { mutableStateOf(true) }
    var satellite by remember { mutableStateOf(false) }
    var landmarksJson by remember { mutableStateOf<String?>(null) }
    val mapController = remember { CourierRouteMapController() }
    // "Manzil o'zgardi": the delivery whose new address is being chosen, and the place under the pin.
    var addressFor by remember { mutableStateOf<String?>(null) }
    var pickedPoint by remember { mutableStateOf<PickedPoint?>(null) }

    fun startAddress(d: DeliveryDto) {
        if (!mapReady) return
        selectedDeliveryId = d.id
        pickedPoint = null
        addressFor = d.id
        mapController.startPick(d.delivery.lat, d.delivery.lng)
    }

    fun stopAddress() {
        if (addressFor == null) return
        addressFor = null
        pickedPoint = null
        mapController.stopPick()
    }

    // A new offer rings, the order was closed or the map died: choosing ends, the order's own screen comes back.
    LaunchedEffect(addressFor, state.offer?.id, state.activeDeliveries, mapFailed) {
        if (addressFor != null && (state.offer != null || mapFailed || state.activeDeliveries.none { it.id == addressFor && it.canChangeAddress })) stopAddress()
    }

    LaunchedEffect(account?.id) {
        if (account != null) {
            val res = app.repository.landmarks()
            if (res is ApiResult.Ok) {
                landmarksJson = buildLandmarksPayload(res.data.landmarks)
            }
        }
    }

    LaunchedEffect(state.activeDeliveries) {
        if (selectedDeliveryId != null && state.activeDeliveries.none { it.id == selectedDeliveryId }) {
            selectedDeliveryId = null
        }
    }

    val density = LocalDensity.current
    var sheetHeightPx by remember { mutableIntStateOf(0) }
    val defaultInsetPx = with(density) {
        when {
            state.offer != null -> 310.dp
            state.activeDeliveries.isNotEmpty() -> 280.dp
            else -> 130.dp
        }.roundToPx()
    }
    val bottomInsetPx = if (sheetHeightPx > 0) sheetHeightPx.coerceAtMost(with(density) { 400.dp.roundToPx() }) else defaultInsetPx
    val payloadJson = remember(liveFix, account?.transport, state.offer, state.activeDeliveries, selectedDeliveryId, bottomInsetPx) {
        buildCourierRoutePayload(
            fix = liveFix,
            transport = account?.transport ?: "MOTO",
            offer = state.offer,
            activeDeliveries = state.activeDeliveries,
            selectedDeliveryId = selectedDeliveryId,
            bottomInsetPx = bottomInsetPx,
        )
    }

    fun toggleDuty(on: Boolean) {
        if (on && !readiness.locationPermission) {
            onAskLocationPermission()
        }
        scope.launch {
            if (on) DutyService.start(context) else DutyService.stop(context)
            val err = app.engine.setDuty(on)
            if (err != null) snack.showSnackbar(err)
        }
    }

    fun acceptOffer(id: String) {
        if (busyId != null) return
        busyId = id
        scope.launch {
            val err = app.engine.acceptOffer(id)
            busyId = null
            if (err != null) snack.showSnackbar(err)
        }
    }

    fun declineOffer(id: String) {
        if (busyId != null) return
        busyId = id
        scope.launch {
            val err = app.engine.declineOffer(id)
            busyId = null
            if (err != null) snack.showSnackbar(err)
        }
    }

    fun deliveryAction(id: String, action: String) {
        if (busyId != null) return
        busyId = id
        scope.launch {
            val err = when {
                action.startsWith(PICKED_UP_WITH_CODE) -> app.engine.pickedUp(id, action.removePrefix(PICKED_UP_WITH_CODE))
                else -> when (action) {
                DeliveryAction.PICKED_UP -> app.engine.pickedUp(id)
                DeliveryAction.ARRIVED -> app.engine.arrived(id)
                DeliveryAction.DELIVERED -> app.engine.delivered(id)
                DeliveryAction.NO_SHOW -> app.engine.noShow(id)
                else -> null
                }
            }
            busyId = null
            if (err != null) snack.showSnackbar(err)
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Image(
                            painter = painterResource(R.drawable.ic_ds_mark_white),
                            contentDescription = null,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.size(30.dp),
                        )
                        Text(account?.name ?: s.appTitle, maxLines = 1)
                    }
                },
                actions = {
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = if (duty) DsEmerald.copy(alpha = 0.45f) else Color.White.copy(alpha = 0.14f),
                        modifier = Modifier.padding(end = 10.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 12.dp, end = 6.dp, top = 2.dp, bottom = 2.dp)) {
                            Text(
                                if (duty) s.dutyOnShort else s.dutyOffShort,
                                color = Color.White,
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(end = 8.dp),
                            )
                            Switch(
                                checked = duty,
                                onCheckedChange = ::toggleDuty,
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = DsEmeraldDark,
                                    checkedTrackColor = DsMint,
                                    uncheckedThumbColor = Color.White,
                                    uncheckedTrackColor = Color.White.copy(alpha = 0.25f),
                                ),
                            )
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = DsEmeraldDark, titleContentColor = Color.White),
            )
        },
        snackbarHost = { SnackbarHost(snack) },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                Tab.entries.forEach { t ->
                    NavigationBarItem(
                        selected = tab == t,
                        onClick = { tab = t },
                        icon = {
                            Icon(
                                when (t) {
                                    Tab.ORDERS -> Icons.Filled.DeliveryDining
                                    Tab.BALANCE -> Icons.Filled.AccountBalanceWallet
                                    Tab.SETTINGS -> Icons.Filled.Settings
                                },
                                contentDescription = null,
                            )
                        },
                        label = { Text(t.label(s), style = MaterialTheme.typography.labelMedium) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = MaterialTheme.colorScheme.primary,
                            selectedTextColor = MaterialTheme.colorScheme.primary,
                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                        ),
                    )
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            // Keep the WebView mounted across tab switches so PMTiles and road graph never reload.
            if (!mapFailed) {
                CourierRouteMap(
                    visible = tab == Tab.ORDERS,
                    payloadJson = payloadJson,
                    satellite = satellite,
                    landmarksJson = landmarksJson,
                    controller = mapController,
                    reloadNonce = mapReloadNonce,
                    onReady = { mapReady = true },
                    onUnavailable = { mapFailed = true },
                    onSelectDelivery = { id -> selectedDeliveryId = id },
                    onRouteStats = { stats -> routeStats = stats },
                    onFollowChanged = { following -> mapFollowing = following },
                    onPicked = { lat, lng -> if (addressFor != null) pickedPoint = PickedPoint(lat, lng) },
                    modifier = Modifier.fillMaxSize(),
                )
            }

            when (tab) {
                Tab.ORDERS -> {
                    if (mapFailed) {
                        OrdersFallbackList(
                            state = state,
                            duty = duty,
                            readiness = readiness,
                            busyId = busyId,
                            selectedDeliveryId = selectedDeliveryId,
                            onSelectDelivery = { selectedDeliveryId = it },
                            onRetryMap = {
                                mapFailed = false
                                mapReady = false
                                mapReloadNonce++
                            },
                            onFix = { tab = Tab.SETTINGS },
                            onRefresh = { app.engine.refreshNow() },
                            onSilence = { app.engine.silence() },
                            onAcceptOffer = ::acceptOffer,
                            onDeclineOffer = ::declineOffer,
                            onDeliveryAction = ::deliveryAction,
                        )
                    } else {
                        OrdersMapSheet(
                            state = state,
                            duty = duty,
                            readiness = readiness,
                            busyId = busyId,
                            mapReady = mapReady,
                            mapFollowing = mapFollowing,
                            satellite = satellite,
                            routeStats = routeStats,
                            selectedDeliveryId = selectedDeliveryId,
                            addressFor = addressFor,
                            pickedPoint = pickedPoint,
                            onChangeAddress = ::startAddress,
                            onAddressClosed = ::stopAddress,
                            onSheetHeightChanged = { sheetHeightPx = it },
                            onSelectDelivery = { selectedDeliveryId = it },
                            onToggleSatellite = { satellite = !satellite },
                            onRecenter = { mapController.recenter() },
                            onFitRoute = { mapController.fitRoute() },
                            onFix = { tab = Tab.SETTINGS },
                            onRefresh = { app.engine.refreshNow() },
                            onSilence = { app.engine.silence() },
                            onAcceptOffer = ::acceptOffer,
                            onDeclineOffer = ::declineOffer,
                            onDeliveryAction = ::deliveryAction,
                        )
                    }
                }
                Tab.BALANCE -> Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                    BalanceTab(state.balance, state.history, onRefresh = { app.engine.refreshNow() })
                }
                Tab.SETTINGS -> Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
                    SettingsTab(
                        readiness = readiness,
                        duty = duty,
                        onToggleDuty = ::toggleDuty,
                        onAskLocationPermission = onAskLocationPermission,
                        onReadinessChanged = onReadinessChanged,
                        onSignedOut = onSignedOut,
                    )
                }
            }
        }
    }
}

@Composable
private fun OrdersMapSheet(
    state: CourierUiState,
    duty: Boolean,
    readiness: Readiness,
    busyId: String?,
    mapReady: Boolean,
    mapFollowing: Boolean,
    satellite: Boolean,
    routeStats: RouteStats?,
    selectedDeliveryId: String?,
    addressFor: String?,
    pickedPoint: PickedPoint?,
    onChangeAddress: (DeliveryDto) -> Unit,
    onAddressClosed: () -> Unit,
    onSheetHeightChanged: (Int) -> Unit,
    onSelectDelivery: (String) -> Unit,
    onToggleSatellite: () -> Unit,
    onRecenter: () -> Unit,
    onFitRoute: () -> Unit,
    onFix: () -> Unit,
    onRefresh: () -> Unit,
    onSilence: () -> Unit,
    onAcceptOffer: (String) -> Unit,
    onDeclineOffer: (String) -> Unit,
    onDeliveryAction: (String, String) -> Unit,
) {
    val s = LocalStrings.current
    val banners = k8Banners(state, s)
    val activeTarget = remember(state.activeDeliveries, selectedDeliveryId, routeStats?.deliveryId) {
        state.activeDeliveries.firstOrNull { it.id == selectedDeliveryId }
            ?: routeStats?.deliveryId?.let { rid -> state.activeDeliveries.firstOrNull { it.id == rid } }
            ?: state.activeDeliveries.firstOrNull()
    }
    val hasRouteTarget = state.offer != null || state.activeDeliveries.isNotEmpty()
    var sheetExpanded by remember { mutableStateOf(false) }
    // At least a third of the screen stays a map; the buttons are pinned, only the text above them scrolls.
    val sheetMax = (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp * 0.56f).dp

    LaunchedEffect(activeTarget?.id, activeTarget?.status) {
        sheetExpanded = activeTarget != null
    }

    val changing = state.activeDeliveries.firstOrNull { it.id == addressFor }.takeIf { state.offer == null }
    BackHandler(enabled = sheetExpanded && activeTarget != null && changing == null) {
        sheetExpanded = false
    }
    BackHandler(enabled = changing != null) { onAddressClosed() }

    Box(Modifier.fillMaxSize()) {
        // Where to go (order on the way), or the status and the offer's timer. Wide only up to the map buttons; the rest of the map stays free.
        val navigating = state.offer == null && activeTarget != null && changing == null
        Column(
            modifier = Modifier.align(Alignment.TopStart).padding(start = 12.dp, top = 12.dp, bottom = 12.dp, end = 66.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (navigating) {
                NavBarOverMap(
                    title = if (activeTarget?.status == "ASSIGNED") s.statusAssigned else s.goToCustomer,
                    stats = routeStats?.takeIf { it.deliveryId == null || it.deliveryId == activeTarget?.id },
                    s = s,
                )
            }
            if (!navigating || state.offline) {
                FloatingStatusPill(
                    offline = state.offline,
                    duty = duty,
                    effectiveOnline = state.effectiveOnline,
                    offerCode = state.offer?.orderCode,
                    s = s,
                )
            }
            state.offer?.let { offer ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OfferTimer(offer.expiresAt, state.clockOffsetMs)
                    if (routeStats != null) {
                        Surface(shape = RoundedCornerShape(50), color = DsInk) {
                            Text(
                                routeSummary(routeStats, s), style = MaterialTheme.typography.labelLarge, color = Color.White, fontWeight = FontWeight.Bold,
                                maxLines = 1, modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp),
                            )
                        }
                    }
                }
            }
        }

        // Right-edge 42dp map control buttons
        Column(
            modifier = Modifier.align(Alignment.TopEnd).padding(12.dp),
            horizontalAlignment = Alignment.End,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            MapIconButton(onClick = onToggleSatellite, highlighted = satellite) {
                Icon(Icons.Filled.Layers, contentDescription = s.mapSatellite, modifier = Modifier.size(20.dp))
            }
            MapIconButton(onClick = onRecenter, highlighted = !mapFollowing) {
                Icon(Icons.Filled.MyLocation, contentDescription = s.mapRecenter, modifier = Modifier.size(20.dp))
            }
            if (hasRouteTarget && changing == null) {
                MapIconButton(onClick = onFitRoute, highlighted = false) {
                    Icon(Icons.Filled.ZoomOutMap, contentDescription = s.mapFitRoute, modifier = Modifier.size(20.dp))
                }
            }
            MapIconButton(onClick = onRefresh, highlighted = false) {
                Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(20.dp))
            }
        }

        if (!mapReady) {
            Surface(
                shape = RoundedCornerShape(50),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                shadowElevation = 4.dp,
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 64.dp),
            ) {
                Row(
                    Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CircularProgressIndicator(Modifier.size(15.dp), strokeWidth = 2.dp)
                    Text(s.mapLoading, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        // Mockup-faithful bottom sheet overlaid only at BottomCenter, keeping the map fully pan/zoom interactive above it.
        Surface(
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
            color = MaterialTheme.colorScheme.surface,
            shadowElevation = 14.dp,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .onSizeChanged { onSheetHeightChanged(it.height) }
                .animateContentSize(),
        ) {
            Column(Modifier.fillMaxWidth()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { if (activeTarget != null) sheetExpanded = !sheetExpanded }
                        .pointerInput(activeTarget?.id) {
                            detectVerticalDragGestures { _, dragAmount ->
                                if (activeTarget != null) {
                                    if (dragAmount < -14f) sheetExpanded = true
                                    else if (dragAmount > 14f) sheetExpanded = false
                                }
                            }
                        }
                        .padding(top = 10.dp, bottom = 8.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(Modifier.width(40.dp).height(4.dp).background(MaterialTheme.colorScheme.outline, RoundedCornerShape(50)))
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    banners.forEach { (text, color) ->
                        NoticeBanner(text, color)
                    }

                    when {
                        state.offer != null -> {
                            OfferSheetContent(
                                offer = state.offer,
                                maxHeight = sheetMax,
                                ringing = state.ringing,
                                busy = busyId == state.offer.id,
                                onAccept = { onAcceptOffer(state.offer.id) },
                                onDecline = { onDeclineOffer(state.offer.id) },
                                onSilence = onSilence,
                            )
                        }
                        changing != null -> {
                            AddressChangeSheet(d = changing, point = pickedPoint, maxHeight = sheetMax, onClose = onAddressClosed, onChanged = onAddressClosed)
                        }
                        activeTarget != null -> {
                            DeliveryPeekCard(
                                d = activeTarget,
                                allDeliveries = state.activeDeliveries,
                                maxHeight = sheetMax,
                                clockOffsetMs = state.clockOffsetMs,
                                expanded = sheetExpanded,
                                busy = busyId == activeTarget.id,
                                onSelectDelivery = onSelectDelivery,
                                onToggleExpand = { sheetExpanded = !sheetExpanded },
                                onChangeAddress = { onChangeAddress(activeTarget) },
                                onAction = { action -> onDeliveryAction(activeTarget.id, action) },
                            )
                        }
                        else -> {
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        if (!state.loaded) s.loading else s.noOrdersTitle,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                    Text(
                                        if (duty) s.noOrdersOnDutyHint else s.noOrdersOffDutyHint,
                                        fontSize = 12.5.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Spacer(Modifier.size(12.dp))
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(s.todayShort, fontSize = 11.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(
                                        som(state.balance?.earnedTodaySom ?: 0, s.somSuffix),
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = MaterialTheme.colorScheme.primary,
                                    )
                                }
                            }
                            courierUpdate(state)?.let { UpdateBanner(it) }
                            if (!readiness.allGood) {
                                ReadinessBanner(readiness, s, onFix)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MapIconButton(
    onClick: () -> Unit,
    highlighted: Boolean,
    content: @Composable () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (highlighted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
        contentColor = if (highlighted) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
        border = if (highlighted) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        shadowElevation = 4.dp,
        modifier = Modifier.size(42.dp),
    ) {
        Box(contentAlignment = Alignment.Center) { content() }
    }
}

@Composable
private fun FloatingStatusPill(
    offline: Boolean,
    duty: Boolean,
    effectiveOnline: Boolean,
    offerCode: String?,
    s: CourierStrings,
) {
    val (text, color) = when {
        offline -> s.statusOffline to UrgentColor
        !duty -> s.dutyOffShort to NeutralColor
        offerCode != null -> "${s.newOfferTitle} • #$offerCode" to OkColor
        !effectiveOnline -> s.statusGpsWaiting to WarnColor
        else -> s.statusOnlineGps to OkColor
    }
    Surface(
        shape = RoundedCornerShape(50),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f)),
        shadowElevation = 4.dp,
    ) {
        Row(
            Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Box(Modifier.size(9.dp).background(color, CircleShape))
            Text(text, color = color, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, maxLines = 1)
        }
    }
}

@Composable
private fun OrdersFallbackList(
    state: CourierUiState,
    duty: Boolean,
    readiness: Readiness,
    busyId: String?,
    selectedDeliveryId: String?,
    onSelectDelivery: (String) -> Unit,
    onRetryMap: () -> Unit,
    onFix: () -> Unit,
    onRefresh: () -> Unit,
    onSilence: () -> Unit,
    onAcceptOffer: (String) -> Unit,
    onDeclineOffer: (String) -> Unit,
    onDeliveryAction: (String, String) -> Unit,
) {
    val s = LocalStrings.current
    val update = courierUpdate(state)
    PullRefresh(onRefresh = onRefresh, modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { StatusStrip(state.offline, duty, state.effectiveOnline, s) }
            item {
                OutlinedButton(onClick = onRetryMap, shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(s.mapRetry)
                }
            }
            k8Banners(state, s).forEachIndexed { i, (text, color) -> item(key = "k8_$i") { NoticeBanner(text, color) } }
            update?.let { u -> item(key = "update") { UpdateBanner(u) } }
            if (!readiness.allGood) item { ReadinessBanner(readiness, s, onFix) }

            state.offer?.let { offer ->
                item(key = "offer_${offer.id}") {
                    OfferCard(
                        offer = offer,
                        clockOffsetMs = state.clockOffsetMs,
                        ringing = state.ringing,
                        busy = busyId == offer.id,
                        onAccept = { onAcceptOffer(offer.id) },
                        onDecline = { onDeclineOffer(offer.id) },
                        onSilence = onSilence,
                    )
                }
            }

            if (state.offer == null && state.activeDeliveries.isEmpty()) {
                item { EmptyOrdersCard(state.loaded, duty, s) }
            }

            items(state.activeDeliveries, key = { it.id }) { d ->
                DeliveryCard(
                    d = d,
                    clockOffsetMs = state.clockOffsetMs,
                    busy = busyId == d.id,
                    selected = d.id == selectedDeliveryId,
                    onSelect = if (state.activeDeliveries.size > 1) {
                        { onSelectDelivery(d.id) }
                    } else null,
                    onAction = { action -> onDeliveryAction(d.id, action) },
                )
            }
        }
    }
}

@Composable
private fun EmptyOrdersCard(loaded: Boolean, duty: Boolean, s: CourierStrings) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (!loaded) {
                Text(s.loading, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                Image(
                    painter = painterResource(R.drawable.ic_courier_bag_logo),
                    contentDescription = null,
                    modifier = Modifier.size(52.dp),
                )
                Spacer(Modifier.size(10.dp))
                Text(s.noOrdersTitle, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.size(4.dp))
                Text(
                    if (duty) s.noOrdersOnDutyHint else s.noOrdersOffDutyHint,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** K8: fake GPS, blocks, duty switched off by the system, strikes, no internet while carrying an order. */
private fun k8Banners(state: CourierUiState, s: CourierStrings): List<Pair<String, Color>> = buildList {
    if (state.mockGps) add(s.k8MockGps to UrgentColor)
    val until = CourierEngine.blockEnd(state.blockedUntil)
    when {
        until != null && until.year >= CourierEngine.FOREVER_YEAR -> add(s.k8BlockedForever to UrgentColor)
        until != null -> add(s.k8BlockedUntil(until.format(BLOCK_FMT)) to UrgentColor)
        state.dutyOffReason == "SILENT" -> add(s.k8OffSilent to UrgentColor)
        state.dutyOffReason == "MISSED_OFFERS" -> add(s.k8OffMissedOffers to WarnColor)
    }
    if (state.activeStrikes > 0 && until == null) add(s.k8Strikes(state.activeStrikes) to WarnColor)
    if (state.offline && state.activeDeliveries.isNotEmpty()) add(s.k8OfflineWithOrder to WarnColor)
}

private val BLOCK_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("dd.MM HH:mm")

@Composable
private fun NoticeBanner(text: String, color: Color) {
    Row(
        Modifier.fillMaxWidth().background(color.copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(Modifier.padding(top = 6.dp).size(10.dp).background(color, RoundedCornerShape(50)))
        Spacer(Modifier.size(10.dp))
        Text(text, color = color, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun StatusStrip(offline: Boolean, duty: Boolean, effectiveOnline: Boolean, s: CourierStrings) {
    val (text, color) = when {
        offline -> s.statusOffline to UrgentColor
        !duty -> s.statusOffDuty to NeutralColor
        !effectiveOnline -> s.statusGpsWaiting to WarnColor
        else -> s.statusOnlineGps to OkColor
    }
    Row(
        Modifier.fillMaxWidth().background(color.copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(10.dp).background(color, RoundedCornerShape(50)))
        Spacer(Modifier.size(10.dp))
        Text(text, color = color, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun ReadinessBanner(r: Readiness, s: CourierStrings, onFix: () -> Unit) {
    val problems = listOfNotNull(
        if (!r.locationPermission) s.probLocPerm else null,
        if (!r.locationEnabled) s.probLocOff else null,
        if (!r.notifications) s.probNotifOff else null,
        if (!r.volume) s.probVolumeLow else null,
        if (!r.battery) s.probBattery else null,
        if (!r.fullScreen) s.probFullScreen else null,
    )
    Column(
        Modifier.fillMaxWidth().background(WarnColor.copy(alpha = 0.12f), RoundedCornerShape(14.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(s.readinessTitle, color = WarnColor, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
        Text(problems.joinToString(", ").replaceFirstChar { it.uppercase() } + ".", style = MaterialTheme.typography.bodyMedium)
        Button(onClick = onFix, shape = RoundedCornerShape(10.dp), colors = ButtonDefaults.buttonColors(containerColor = WarnColor)) {
            Text(s.readinessFix)
        }
    }
}
