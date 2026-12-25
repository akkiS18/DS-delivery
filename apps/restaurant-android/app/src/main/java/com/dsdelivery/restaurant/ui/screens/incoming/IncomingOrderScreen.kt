package com.dsdelivery.restaurant.ui.screens.incoming

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import com.dsdelivery.restaurant.data.alarm.IncomingQueue
import com.dsdelivery.restaurant.data.alarm.OrderWatcher
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.formatClock
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.dsdelivery.restaurant.ui.components.PayTag
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.InkSoft
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How long an opened alert waits for the order list before the app gives up on the page (the app was just started). */
private const val LIST_WAIT_MS = 15_000L

/** After the next order takes the place of the accepted one the button rests: a double tap must not accept an order nobody has read. */
private const val SETTLE_MS = 900L

/**
 * The full-screen "Yangi buyurtma" page (mockup 12.2): opens from the ringing notification, also over the lock screen. One order at a time, first
 * come first shown; "Qabul qildim" brings the next one, and after the last the page closes. The app under it stays where it was.
 */
@Composable
fun IncomingOrderHost(requested: Boolean, watcher: OrderWatcher, repository: RestaurantRepository, onOpenOrder: (String) -> Unit, onClose: () -> Unit) {
    if (!requested) return
    val waiting by watcher.waiting.collectAsState()
    val ringing by watcher.ringing.collectAsState()
    val scope = rememberCoroutineScope()
    var done by remember { mutableStateOf(emptySet<String>()) }
    var queue by remember { mutableStateOf(emptyList<String>()) }
    var opened by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(waiting, done) {
        queue = IncomingQueue.next(queue, waiting.map { it.id }, done)
        if (queue.isNotEmpty()) opened = true else if (opened) onClose()
    }
    LaunchedEffect(Unit) { delay(LIST_WAIT_MS); if (!opened) onClose() }

    val order = queue.firstOrNull()?.let { id -> waiting.firstOrNull { it.id == id } } ?: return
    val rest = queue.drop(1).mapNotNull { id -> waiting.firstOrNull { it.id == id }?.orderNumberDisplay }
    BackHandler(onBack = onClose)
    GreenBars()
    // Everything about one order (error, button rest, scroll) starts anew with the next one.
    key(order.id) {
        LaunchedEffect(Unit) { error = null }
        IncomingOrderPage(
            order = order, rest = rest, ringing = ringing, busy = busy, error = error,
            onAccept = {
                busy = true
                error = null
                scope.launch {
                    when (val r = repository.setPrepTime(order.id, null, "PREPARING")) {
                        is Resource.Success -> { done = done + order.id; watcher.answered(order.id) }
                        // It may have been accepted on another phone or cancelled: the fresh list then takes it off the page.
                        is Resource.Error -> { error = r.message; watcher.pollOnceNow() }
                        Resource.Loading -> {}
                    }
                    busy = false
                }
            },
            onOpen = { onClose(); onOpenOrder(order.id) },
            onSilence = { watcher.silence(); onClose() },
            onClose = onClose
        )
    }
}

@Composable
private fun IncomingOrderPage(
    order: Order, rest: List<String>, ringing: Boolean, busy: Boolean, error: String?,
    onAccept: () -> Unit, onOpen: () -> Unit, onSilence: () -> Unit, onClose: () -> Unit
) {
    var settled by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(SETTLE_MS); settled = true }
    Surface(color = BrandPrimary, contentColor = Color.White, modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize().padding(start = 20.dp, end = 20.dp, top = 28.dp, bottom = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(modifier = Modifier.size(92.dp).background(Color.White.copy(alpha = 0.16f), CircleShape), contentAlignment = Alignment.Center) {
                Box(modifier = Modifier.size(68.dp).background(Color.White, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.NotificationsActive, contentDescription = null, tint = BrandPrimary, modifier = Modifier.size(34.dp))
                }
            }
            Text("Yangi buyurtma", fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 14.dp))
            Text(order.orderNumberDisplay, fontSize = 44.sp, lineHeight = 52.sp, fontWeight = FontWeight.ExtraBold)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                order.createdAtMillis?.let { Text(formatClock(it), fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
                PayTag(cash = order.paymentMethod == "CASH")
                if (order.pickup) Text("Olib ketadi", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
            // The card takes what is left between the number and the buttons; a long order scrolls inside it, the buttons never leave the screen.
            Box(modifier = Modifier.weight(1f).fillMaxWidth().padding(vertical = 16.dp), contentAlignment = Alignment.TopCenter) {
                Surface(color = Color.White, contentColor = Ink, shape = RoundedCornerShape(20.dp), onClick = onOpen, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(18.dp)) {
                        Column(modifier = Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            order.items.forEach { item ->
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        "${item.quantity}×", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Color.White, textAlign = TextAlign.Center,
                                        modifier = Modifier.widthIn(min = 42.dp).background(BrandPrimary, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                    Spacer(Modifier.width(12.dp))
                                    Text(item.name, fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                }
                            }
                            if (order.items.isEmpty()) Text("${order.itemsCount} ta mahsulot", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        }
                        HorizontalDivider(color = Color(0xFFD5E0DD), modifier = Modifier.padding(vertical = 12.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Jami", fontSize = 16.sp, color = InkSoft, modifier = Modifier.weight(1f))
                            Text(order.formattedTotal, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = BrandPrimary)
                        }
                    }
                }
            }
            if (error != null) Text(error, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().background(Color(0xFFB42318), RoundedCornerShape(12.dp)).padding(12.dp))
            else if (rest.isNotEmpty()) Text("Navbatda yana ${rest.size} ta: ${rest.joinToString()}", fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, maxLines = 2)
            Spacer(Modifier.size(12.dp))
            Button(
                // A payment somebody must check by hand is not one tap: that order opens as usual.
                onClick = if (order.needsPrepChoice) onAccept else onOpen, enabled = settled && !busy, shape = CircleShape,
                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = BrandPrimary, disabledContainerColor = Color.White.copy(alpha = 0.7f), disabledContentColor = BrandPrimary),
                modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp)
            ) {
                if (busy) CircularProgressIndicator(color = BrandPrimary, strokeWidth = 3.dp, modifier = Modifier.size(26.dp))
                else Text(if (order.needsPrepChoice) "Qabul qildim" else "Buyurtmani ochish", fontSize = 20.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.size(12.dp))
            OutlinedButton(
                onClick = if (ringing) onSilence else onClose, shape = CircleShape, border = BorderStroke(1.dp, Color.White),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White), modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)
            ) {
                if (ringing) {
                    Icon(Icons.Default.NotificationsOff, contentDescription = null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                }
                Text(if (ringing) "Ovozni o‘chirish" else "Ro‘yxatga o‘tish", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/** Green system bars with light icons while the page is open; the ones of the screen below come back after it. */
@Composable
private fun GreenBars() {
    val view = LocalView.current
    DisposableEffect(Unit) {
        val window = (view.context as? Activity)?.window
        val bars = window?.let { WindowCompat.getInsetsController(it, view) }
        @Suppress("DEPRECATION") val before = window?.let { it.statusBarColor to it.navigationBarColor }
        val lightBefore = bars?.let { it.isAppearanceLightStatusBars to it.isAppearanceLightNavigationBars }
        @Suppress("DEPRECATION")
        window?.apply { statusBarColor = BrandPrimary.toArgb(); navigationBarColor = BrandPrimary.toArgb() }
        bars?.apply { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false }
        onDispose {
            @Suppress("DEPRECATION")
            before?.let { (status, nav) -> window.statusBarColor = status; window.navigationBarColor = nav }
            lightBefore?.let { (status, nav) -> bars.isAppearanceLightStatusBars = status; bars.isAppearanceLightNavigationBars = nav }
        }
    }
}
