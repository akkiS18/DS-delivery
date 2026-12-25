package com.dsdelivery.courier.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.EditLocationAlt
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.data.DeliveryAction
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.data.MapLinksDto
import kotlinx.coroutines.delay

/** The delivery in hand, over the map: where now, whom to call, how much cash, and the next button always in sight. */
@Composable
fun DeliveryPeekCard(
    d: DeliveryDto,
    allDeliveries: List<DeliveryDto>,
    maxHeight: Dp?,
    clockOffsetMs: Long,
    expanded: Boolean,
    busy: Boolean,
    onSelectDelivery: (String) -> Unit,
    onToggleExpand: () -> Unit,
    onChangeAddress: () -> Unit,
    onAction: (String) -> Unit,
) {
    val s = LocalStrings.current
    val look = statusLook(d.status, s)
    val tone = toneColor(look.tone)
    val context = LocalContext.current
    var confirm by remember { mutableStateOf<String?>(null) }

    val noShowEndMs = remember(d.noShowAvailableAt) {
        d.noShowAvailableAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
    }
    var noShowLeftSec by remember(noShowEndMs, clockOffsetMs) {
        mutableStateOf(noShowEndMs?.let { ((it - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0) } ?: 0L)
    }
    LaunchedEffect(noShowEndMs, clockOffsetMs) {
        if (noShowEndMs == null) return@LaunchedEffect
        while (true) {
            noShowLeftSec = ((noShowEndMs - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0)
            delay(1000)
        }
    }

    val isPickup = d.status == "ASSIGNED"
    val targetTitle = if (isPickup) d.restaurant.name else d.delivery.address
    val targetPhone = if (isPickup) d.restaurant.phone else d.delivery.customerPhone
    val money = tripMoney(d.payment)

    PinnedSheet(
        maxHeight = maxHeight,
        body = {
            if (allDeliveries.size > 1) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    allDeliveries.forEachIndexed { idx, item ->
                        val active = item.id == d.id
                        Surface(
                            onClick = { onSelectDelivery(item.id) },
                            shape = RoundedCornerShape(14.dp),
                            color = if (active) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
                            border = BorderStroke(if (active) 2.dp else 1.dp, if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline),
                            modifier = Modifier.weight(1f),
                        ) {
                            Text(
                                "${idx + 1}. #${item.orderCode}",
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 13.dp),
                            )
                        }
                    }
                }
            }

            StepBar(tripStep(d.status, d.arrivedAt != null))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("#${d.orderCode}", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, maxLines = 1)
                if (d.isTest) Chip(s.chipTest, NeutralColor)
                Text(look.label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = tone, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                TextButton(onClick = onToggleExpand) { Text(if (expanded) s.sheetCollapse else s.sheetExpand, fontWeight = FontWeight.Bold, maxLines = 1) }
            }

            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(targetTitle, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, maxLines = if (expanded) 5 else 2, overflow = TextOverflow.Ellipsis)
                    if (isPickup) Text(d.restaurant.address ?: s.addressMissing, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (!targetPhone.isNullOrBlank()) Text(targetPhone, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (!targetPhone.isNullOrBlank()) RoundAction(Icons.Filled.Call, targetPhone) { dial(context, targetPhone) }
                OtherMapButton(
                    map = if (isPickup) d.restaurant.map else d.delivery.map,
                    lat = if (isPickup) d.restaurant.lat else d.delivery.lat,
                    lng = if (isPickup) d.restaurant.lng else d.delivery.lng,
                    s = s, context = context, round = true,
                )
            }

            if (isPickup) {
                Text(
                    if (d.food.ready) s.foodReady + (clockOf(d.food.readyAt)?.let { " ($it)" } ?: "") else s.foodCooking,
                    style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold, color = if (d.food.ready) MaterialTheme.colorScheme.primary else WarnColor,
                )
            }
            MoneyBox(money, atDoor = !isPickup, s = s)

            if (expanded) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(s.youKeep, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Text(som(d.courierSom, s.somSuffix), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                }
                if (d.dsShareSom > 0) {
                    Text(
                        s.feeBreakdown(som(d.deliveryFeeSom, s.somSuffix), som(d.dsShareSom, s.somSuffix)),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (isPickup) StopRow(customer = true, title = d.delivery.address, note = d.delivery.roadM?.let { s.roadDistance(routeDistance(it, s)) }, maxLines = 5)
                else StopRow(customer = false, title = d.restaurant.name, note = d.restaurant.phone)
                if (d.canChangeAddress) {
                    OutlinedButton(
                        onClick = onChangeAddress, enabled = !busy, shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline), modifier = Modifier.fillMaxWidth().height(50.dp),
                    ) {
                        Icon(Icons.Filled.EditLocationAlt, null, Modifier.size(20.dp))
                        Spacer(Modifier.size(8.dp))
                        Text(s.addrBtn, style = MaterialTheme.typography.labelLarge, maxLines = 1)
                    }
                }
            }
            if (d.arrivedAt != null) {
                Text(
                    if (noShowLeftSec > 0) s.waitingAtDoor(mmss(noShowLeftSec)) else s.tenMinPassed,
                    color = if (noShowLeftSec > 0) WarnColor else UrgentColor,
                    style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold,
                )
            }
            d.deliverBlockedReason?.let { Text(it, color = WarnColor, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold) }
        },
        footer = {
            val forward = d.actions.filter { it != DeliveryAction.NO_SHOW }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                forward.forEach { action ->
                    // "Yetib keldim" is a step on the way; the last forward button is the one that finishes it.
                    val main = action == forward.last()
                    Button(
                        onClick = {
                            if (action == DeliveryAction.DELIVERED || (action == DeliveryAction.PICKED_UP && d.handoverCodeNeeded)) confirm = action
                            else onAction(action)
                        },
                        enabled = !busy && (action != DeliveryAction.DELIVERED || d.deliverBlockedReason == null),
                        shape = RoundedCornerShape(16.dp),
                        contentPadding = PaddingValues(horizontal = 8.dp),
                        colors = if (main) ButtonDefaults.buttonColors()
                        else ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primaryContainer, contentColor = MaterialTheme.colorScheme.onPrimaryContainer),
                        modifier = Modifier.weight(if (main) 1.3f else 1f).height(58.dp),
                    ) {
                        if (busy && main) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                        else Text(actionLabel(action, s), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, maxLines = 1)
                    }
                }
            }
            if (expanded && DeliveryAction.NO_SHOW in d.actions) {
                val enabled = !busy && noShowLeftSec <= 0
                OutlinedButton(
                    onClick = { confirm = DeliveryAction.NO_SHOW },
                    enabled = enabled,
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    border = BorderStroke(1.5.dp, if (enabled) MaterialTheme.colorScheme.error else NeutralColor.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                ) {
                    Text(if (noShowLeftSec > 0) s.noShowLockedBtn(mmss(noShowLeftSec)) else actionLabel(DeliveryAction.NO_SHOW, s), style = MaterialTheme.typography.labelLarge, maxLines = 1)
                }
            }
        },
    )

    confirm?.let { action ->
        if (action == DeliveryAction.PICKED_UP) HandoverCodeDialog(
            orderCode = d.orderCode,
            s = s,
            onCode = { confirm = null; onAction(PICKED_UP_WITH_CODE + it) },
            onNoCode = { confirm = null; onAction(DeliveryAction.PICKED_UP) },
            onDismiss = { confirm = null },
        ) else DeliveryConfirmDialog(
            action = action,
            isCash = d.payment.method == "CASH",
            s = s,
            onConfirm = { confirm = null; onAction(action) },
            onDismiss = { confirm = null },
        )
    }
}

/** Active delivery card: 3-step flow (Picked up -> Arrived -> Delivered / No-show). */
@Composable
fun DeliveryCard(
    d: DeliveryDto,
    clockOffsetMs: Long,
    busy: Boolean,
    selected: Boolean = false,
    onSelect: (() -> Unit)? = null,
    onAction: (String) -> Unit,
) {
    val s = LocalStrings.current
    val look = statusLook(d.status, s)
    val tone = toneColor(look.tone)
    val context = LocalContext.current
    var confirm by remember { mutableStateOf<String?>(null) }

    val noShowEndMs = remember(d.noShowAvailableAt) {
        d.noShowAvailableAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
    }
    var noShowLeftSec by remember(noShowEndMs, clockOffsetMs) {
        mutableStateOf(noShowEndMs?.let { ((it - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0) } ?: 0L)
    }
    LaunchedEffect(noShowEndMs, clockOffsetMs) {
        if (noShowEndMs == null) return@LaunchedEffect
        while (true) {
            noShowLeftSec = ((noShowEndMs - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0)
            delay(1000)
        }
    }

    val cardModifier = if (onSelect != null) Modifier.fillMaxWidth().clickable { onSelect() } else Modifier.fillMaxWidth()

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = cardModifier,
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("#${d.orderCode}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                if (d.isTest) {
                    Chip(s.chipTest, NeutralColor)
                    Spacer(Modifier.size(6.dp))
                }
                Chip(look.label, tone)
            }

            PlaceBlock(
                title = s.pickupLabel,
                name = d.restaurant.name,
                address = d.restaurant.address,
                phone = d.restaurant.phone,
                map = d.restaurant.map,
                lat = d.restaurant.lat,
                lng = d.restaurant.lng,
                s = s,
                context = context,
            )

            PlaceBlock(
                title = s.dropoffLabel,
                name = null,
                address = d.delivery.address,
                note = d.delivery.roadM?.let { s.roadDistance(routeDistance(it, s)) },
                phone = d.delivery.customerPhone,
                map = d.delivery.map,
                lat = d.delivery.lat,
                lng = d.delivery.lng,
                s = s,
                context = context,
            )

            val foodText = when {
                d.food.ready -> s.foodReady + (clockOf(d.food.readyAt)?.let { " ($it)" } ?: "")
                else -> s.foodCooking
            }
            Text(foodText, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = if (d.food.ready) OkColor else MaterialTheme.colorScheme.onSurface)

            MoneyBox(tripMoney(d.payment), atDoor = d.status != "ASSIGNED", s = s)
            Text("${s.youKeep}: ${som(d.courierSom, s.somSuffix)}", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)

            d.deliverBlockedReason?.let { Text(it, color = WarnColor, style = MaterialTheme.typography.bodyMedium) }

            if (d.arrivedAt != null) {
                Text(
                    if (noShowLeftSec > 0) s.waitingAtDoor(mmss(noShowLeftSec)) else s.tenMinPassed,
                    color = if (noShowLeftSec > 0) WarnColor else UrgentColor,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                d.actions.forEach { action ->
                    when (action) {
                        DeliveryAction.PICKED_UP -> {
                            Button(
                                onClick = { if (d.handoverCodeNeeded) confirm = action else onAction(action) },
                                enabled = !busy,
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary),
                                modifier = Modifier.fillMaxWidth().height(56.dp),
                            ) {
                                if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                                else Text(actionLabel(action, s), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                        DeliveryAction.ARRIVED -> {
                            OutlinedButton(
                                onClick = { onAction(action) },
                                enabled = !busy,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.fillMaxWidth().height(50.dp),
                            ) {
                                Text(actionLabel(action, s), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                        DeliveryAction.DELIVERED -> {
                            val enabled = !busy && d.deliverBlockedReason == null
                            Button(
                                onClick = { confirm = action },
                                enabled = enabled,
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary),
                                modifier = Modifier.fillMaxWidth().height(58.dp),
                            ) {
                                if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                                else Text(actionLabel(action, s), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                        DeliveryAction.NO_SHOW -> {
                            val enabled = !busy && noShowLeftSec <= 0
                            OutlinedButton(
                                onClick = { confirm = action },
                                enabled = enabled,
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor),
                                border = BorderStroke(1.5.dp, if (enabled) UrgentColor else NeutralColor.copy(alpha = 0.4f)),
                                modifier = Modifier.fillMaxWidth().height(50.dp),
                            ) {
                                Text(
                                    if (noShowLeftSec > 0) s.noShowLockedBtn(mmss(noShowLeftSec)) else actionLabel(action, s),
                                    style = MaterialTheme.typography.labelLarge,
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    confirm?.let { action ->
        if (action == DeliveryAction.PICKED_UP) HandoverCodeDialog(
            orderCode = d.orderCode,
            s = s,
            onCode = { confirm = null; onAction(PICKED_UP_WITH_CODE + it) },
            onNoCode = { confirm = null; onAction(DeliveryAction.PICKED_UP) },
            onDismiss = { confirm = null },
        ) else DeliveryConfirmDialog(
            action = action,
            isCash = d.payment.method == "CASH",
            s = s,
            onConfirm = { confirm = null; onAction(action) },
            onDismiss = { confirm = null },
        )
    }
}

/** "Taomni oldim" with the restaurant's three digits travels as one action string: PICKED_UP:472. */
internal const val PICKED_UP_WITH_CODE = "PICKED_UP:"

/** The restaurant says three digits; without them (its phone is off) the food is still taken, and DS sees that in the order's history. */
@Composable
private fun HandoverCodeDialog(orderCode: String, s: CourierStrings, onCode: (String) -> Unit, onNoCode: () -> Unit, onDismiss: () -> Unit) {
    var code by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(s.handoverTitle(orderCode)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(s.handoverBody)
                androidx.compose.material3.OutlinedTextField(
                    value = code,
                    onValueChange = { v -> code = v.filter { it in '0'..'9' }.take(3) },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.headlineMedium.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center, letterSpacing = 8.sp),
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.NumberPassword),
                    modifier = Modifier.fillMaxWidth(),
                )
                TextButton(onClick = onNoCode) { Text(s.handoverNoCode) }
            }
        },
        confirmButton = { TextButton(onClick = { onCode(code) }, enabled = code.length == 3) { Text(s.actPickedUp) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(s.cancelBack) } },
    )
}

@Composable
private fun DeliveryConfirmDialog(
    action: String,
    isCash: Boolean,
    s: CourierStrings,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    val (title, body, okText) = if (action == DeliveryAction.DELIVERED) {
        Triple(s.confirmDeliveredTitle, s.confirmDeliveredBody, s.confirmDeliveredOk)
    } else {
        Triple(
            s.confirmNoShowTitle,
            if (isCash) s.confirmNoShowCashBody else s.confirmNoShowCardBody,
            s.confirmNoShowOk,
        )
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(body) },
        confirmButton = { TextButton(onClick = onConfirm) { Text(okText) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(s.cancelBack) } },
    )
}

@Composable
private fun Chip(text: String, color: Color) {
    Box(Modifier.background(color, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 5.dp)) {
        Text(text, color = Color.White, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PlaceBlock(
    title: String,
    name: String?,
    address: String?,
    phone: String?,
    map: MapLinksDto?,
    lat: Double?,
    lng: Double?,
    s: CourierStrings,
    context: Context,
    note: String? = null,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        if (name != null) Text(name, style = MaterialTheme.typography.titleMedium)
        Text(address ?: s.addressMissing, style = MaterialTheme.typography.bodyLarge)
        note?.let { Text(it, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
            if (!phone.isNullOrBlank()) {
                OutlinedButton(onClick = { dial(context, phone) }, shape = RoundedCornerShape(10.dp)) {
                    Icon(Icons.Filled.Call, null, Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text(phone, style = MaterialTheme.typography.bodyMedium)
                }
            }
            OtherMapButton(map = map, lat = lat, lng = lng, s = s, context = context)
        }
    }
}

@Composable
private fun OtherMapButton(
    map: MapLinksDto?,
    lat: Double?,
    lng: Double?,
    s: CourierStrings,
    context: Context,
    round: Boolean = false,
) {
    if (map != null || (lat != null && lng != null)) {
    var menuOpen by remember { mutableStateOf(false) }
    val label = if (map != null) s.mapOtherApps else s.genericMap
    val open = {
        if (map != null) menuOpen = true
        else openUrl(context, "geo:$lat,$lng?q=$lat,$lng", s)
    }
    Box {
        if (round) RoundAction(Icons.Filled.Map, label, open)
        else OutlinedButton(onClick = open, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
            Icon(Icons.Filled.Map, null, Modifier.size(17.dp))
            Spacer(Modifier.size(5.dp))
            Text(label, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 1)
        }
        if (map != null) {
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                DropdownMenuItem(
                    text = { Text(s.yandexMap) },
                    onClick = { menuOpen = false; openUrl(context, map.yandex, s) },
                )
                DropdownMenuItem(
                    text = { Text(s.googleMap) },
                    onClick = { menuOpen = false; openUrl(context, map.google, s) },
                )
            }
        }
    }
    }
}

private fun dial(context: Context, phone: String) {
    runCatching {
        context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + dialable(phone))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

private fun openUrl(context: Context, url: String, s: CourierStrings) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(context, s.noMapApp, Toast.LENGTH_SHORT).show()
    }
}
