package com.dsdelivery.courier.ui

import android.content.Context
import android.os.PowerManager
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
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.core.CourierUiState
import com.dsdelivery.courier.data.DeliveryAction
import com.dsdelivery.courier.service.DutyService
import kotlinx.coroutines.launch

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

private enum class Tab(val label: String) {
    ORDERS("Buyurtmalar"),
    BALANCE("Balans"),
    SETTINGS("Sozlamalar"),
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
                title = { Text(account?.name ?: "DS Kuryer", maxLines = 1) },
                actions = {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(end = 10.dp)) {
                        Text(
                            if (duty) "Işdaman" else "Damda",
                            color = Color.White,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(end = 8.dp),
                        )
                        Switch(checked = duty, onCheckedChange = ::toggleDuty)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = CourierGreen, titleContentColor = Color.White),
            )
        },
        snackbarHost = { SnackbarHost(snack) },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                Tab.values().forEach { t ->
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
                        label = { Text(t.label) },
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
    PullRefresh(onRefresh = onRefresh, modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { StatusStrip(state.offline, duty, state.effectiveOnline) }
            if (!readiness.allGood) item { ReadinessBanner(readiness, onFix) }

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
                    Column(Modifier.fillMaxWidth().padding(top = 48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        if (!state.loaded) {
                            Text("Yuklanmoqda…", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        } else {
                            Text("Hozir buyurtma yöq", style = MaterialTheme.typography.titleMedium)
                            Spacer(Modifier.size(6.dp))
                            Text(
                                if (duty) "Yangi taklif kelsa, telefon baland ovozda çaladi." else "«Işdaman»ni yoqing — şunda buyurtma takliflari keladi.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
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

@Composable
private fun StatusStrip(offline: Boolean, duty: Boolean, effectiveOnline: Boolean) {
    val (text, color) = when {
        offline -> "Ulaniş yöq — yangi takliflar kelmayapti" to UrgentColor
        !duty -> "Işda emasman — takliflar öçirilgan" to NeutralColor
        !effectiveOnline -> "GPS kutilmoqda — joylaşuv aniqlanmoqda" to WarnColor
        else -> "Işdaman • GPS faol" to OkColor
    }
    Row(
        Modifier.fillMaxWidth().background(color.copy(alpha = 0.12f), RoundedCornerShape(12.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(10.dp).background(color, RoundedCornerShape(50)))
        Spacer(Modifier.size(10.dp))
        Text(text, color = color, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun ReadinessBanner(r: Readiness, onFix: () -> Unit) {
    val problems = listOfNotNull(
        if (!r.locationPermission) "GPS ruxsati berilmagan" else null,
        if (!r.locationEnabled) "telefonda GPS öçiq" else null,
        if (!r.notifications) "bildirişnomalar öçirilgan" else null,
        if (!r.volume) "signal ovozi past" else null,
        if (!r.battery) "batareya tejaş yoqilgan" else null,
        if (!r.fullScreen) "töliq ekran ruxsati yöq" else null,
    )
    Column(
        Modifier.fillMaxWidth().background(WarnColor.copy(alpha = 0.12f), RoundedCornerShape(12.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("Ilova tizimda öçib qolişi mumkin", color = WarnColor, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyLarge)
        Text(problems.joinToString(", ").replaceFirstChar { it.uppercase() } + ".", style = MaterialTheme.typography.bodyMedium)
        Button(onClick = onFix, colors = ButtonDefaults.buttonColors(containerColor = WarnColor)) { Text("Tuzatiş") }
    }
}
