package com.dsdelivery.courier.ui

import android.content.Context
import android.os.PowerManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.DeliveryDining
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.R
import com.dsdelivery.courier.core.CourierEngine
import com.dsdelivery.courier.core.CourierUiState
import com.dsdelivery.courier.data.DeliveryAction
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
    var tab by remember { mutableStateOf(Tab.ORDERS) }
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var busyId by remember { mutableStateOf<String?>(null) }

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
            when (tab) {
                Tab.ORDERS -> OrdersTab(
                    state = state,
                    duty = duty,
                    readiness = readiness,
                    busyId = busyId,
                    onFix = { tab = Tab.SETTINGS },
                    onRefresh = { app.engine.refreshNow() },
                    onSilence = { app.engine.silence() },
                    onAcceptOffer = { id ->
                        if (busyId == null) {
                            busyId = id
                            scope.launch {
                                val err = app.engine.acceptOffer(id)
                                busyId = null
                                if (err != null) snack.showSnackbar(err)
                            }
                        }
                    },
                    onDeclineOffer = { id ->
                        if (busyId == null) {
                            busyId = id
                            scope.launch {
                                val err = app.engine.declineOffer(id)
                                busyId = null
                                if (err != null) snack.showSnackbar(err)
                            }
                        }
                    },
                    onDeliveryAction = { id, action ->
                        if (busyId == null) {
                            busyId = id
                            scope.launch {
                                val err = when (action) {
                                    DeliveryAction.PICKED_UP -> app.engine.pickedUp(id)
                                    DeliveryAction.ARRIVED -> app.engine.arrived(id)
                                    DeliveryAction.DELIVERED -> app.engine.delivered(id)
                                    DeliveryAction.NO_SHOW -> app.engine.noShow(id)
                                    else -> null
                                }
                                busyId = null
                                if (err != null) snack.showSnackbar(err)
                            }
                        }
                    },
                )
                Tab.BALANCE -> BalanceTab(state.balance, state.history, onRefresh = { app.engine.refreshNow() })
                Tab.SETTINGS -> SettingsTab(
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

@Composable
private fun OrdersTab(
    state: CourierUiState,
    duty: Boolean,
    readiness: Readiness,
    busyId: String?,
    onFix: () -> Unit,
    onRefresh: () -> Unit,
    onSilence: () -> Unit,
    onAcceptOffer: (String) -> Unit,
    onDeclineOffer: (String) -> Unit,
    onDeliveryAction: (String, String) -> Unit,
) {
    val s = LocalStrings.current
    PullRefresh(onRefresh = onRefresh, modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { StatusStrip(state.offline, duty, state.effectiveOnline, s) }
            k8Banners(state, s).forEachIndexed { i, (text, color) -> item(key = "k8_$i") { NoticeBanner(text, color) } }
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
                item {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        modifier = Modifier.fillMaxWidth().padding(top = 20.dp),
                    ) {
                        Column(
                            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 32.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            if (!state.loaded) {
                                Text(s.loading, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            } else {
                                Image(
                                    painter = painterResource(R.drawable.ic_courier_bag_logo),
                                    contentDescription = null,
                                    modifier = Modifier.size(64.dp),
                                )
                                Spacer(Modifier.size(12.dp))
                                Text(s.noOrdersTitle, style = MaterialTheme.typography.titleMedium)
                                Spacer(Modifier.size(6.dp))
                                Text(
                                    if (duty) s.noOrdersOnDutyHint else s.noOrdersOffDutyHint,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }

            items(state.activeDeliveries, key = { it.id }) { d ->
                DeliveryCard(
                    d = d,
                    clockOffsetMs = state.clockOffsetMs,
                    busy = busyId == d.id,
                    onAction = { action -> onDeliveryAction(d.id, action) },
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
