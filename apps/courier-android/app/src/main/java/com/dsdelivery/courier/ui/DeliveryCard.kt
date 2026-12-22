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
import androidx.compose.material.icons.filled.Map
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.data.DeliveryAction
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.data.MapLinksDto
import kotlinx.coroutines.delay

/** Yandex Pro / mockup-faithful interactive bottom sheet content for the active target delivery. */
@Composable
fun DeliveryPeekCard(
    d: DeliveryDto,
    allDeliveries: List<DeliveryDto>,
    routeStats: RouteStats?,
    clockOffsetMs: Long,
    expanded: Boolean,
    busy: Boolean,
    onSelectDelivery: (String) -> Unit,
    onToggleExpand: () -> Unit,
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
    val targetLabel = if (isPickup) s.pickupAddressLabel else s.dropoffAddressLabel
    val targetAddress = if (isPickup) {
        d.restaurant.name + (d.restaurant.address?.let { " — $it" } ?: "")
    } else {
        d.delivery.address
    }
    val targetPhone = if (isPickup) d.restaurant.phone else d.delivery.customerPhone
    val targetMap = if (isPickup) d.restaurant.map else d.delivery.map
    val targetLat = if (isPickup) d.restaurant.lat else d.delivery.lat
    val targetLng = if (isPickup) d.restaurant.lng else d.delivery.lng
    val primaryAction = d.actions.firstOrNull { it != DeliveryAction.NO_SHOW }
    val secondaryDelivered = expanded && d.actions.contains(DeliveryAction.DELIVERED) && primaryAction != DeliveryAction.DELIVERED
    val secondaryNoShow = expanded && d.actions.contains(DeliveryAction.NO_SHOW)

    val (pillBg, pillFg) = when (d.status) {
        "ASSIGNED" -> Color(0xFFFEF3C7) to Color(0xFFB45309)
        "PICKED_UP" -> Color(0xFFE6F4EE) to Color(0xFF087F5B)
        else -> tone.copy(alpha = 0.14f) to tone
    }

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (allDeliveries.size > 1) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                allDeliveries.forEachIndexed { idx, item ->
                    val active = item.id == d.id
                    Surface(
                        onClick = { onSelectDelivery(item.id) },
                        shape = RoundedCornerShape(12.dp),
                        color = if (active) Color(0xFFE7F6EE) else Color(0xFFF8FAFC),
                        border = BorderStroke(
                            if (active) 1.5.dp else 1.dp,
                            if (active) Color(0xFF087F5B) else Color(0xFFE2E8F0),
                        ),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            "${idx + 1} · #${item.orderCode}" +
                                if (active && routeStats != null) " (${routeDistance(routeStats.distanceM, s)})" else "",
                            fontSize = 12.5.sp,
                            color = if (active) Color(0xFF064E3B) else Color(0xFF475569),
                            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        )
                    }
                }
            }
        }

        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("#${d.orderCode}", fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, color = Color(0xFF0F172A))
            Surface(shape = RoundedCornerShape(50), color = pillBg) {
                Text(
                    look.label,
                    color = pillFg,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
            if (d.isTest) {
                Surface(shape = RoundedCornerShape(50), color = Color(0xFFE2E8F0)) {
                    Text(
                        s.chipTest,
                        color = Color(0xFF475569),
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            Text(
                if (expanded) s.sheetCollapse else s.sheetExpand,
                fontSize = 13.sp,
                color = Color(0xFF087F5B),
                fontWeight = FontWeight.Bold,
                modifier = Modifier.clickable(onClick = onToggleExpand).padding(vertical = 4.dp),
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(targetLabel, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF526B6C))
            Text(
                targetAddress,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                lineHeight = 22.sp,
                color = Color(0xFF0F172A),
                maxLines = if (expanded) 3 else 2,
                overflow = TextOverflow.Ellipsis,
            )
            d.delivery.roadM?.let {
                Text(s.roadDistance(routeDistance(it, s)), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF1E293B))
            }
        }

        if (expanded) {
            val foodText = when {
                d.food.ready -> s.foodReady + (clockOf(d.food.readyAt)?.let { " ($it)" } ?: "")
                else -> s.foodCooking
            }
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = Color(0xFFF8FAFC),
                border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            foodText,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (d.food.ready) Color(0xFF087F5B) else Color(0xFFB45309),
                        )
                        Text(
                            s.youEarnShort(som(d.courierSom, s.somSuffix)),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF0F172A),
                        )
                    }

                    if (d.payment.method == "CASH") {
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            if (d.payment.payToRestaurantSom > 0) {
                                Text(
                                    s.cashPayRestTitle(som(d.payment.payToRestaurantSom, s.somSuffix)),
                                    color = WarnColor,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            Text(
                                s.cashCollectTitle(som(d.payment.collectFromCustomerSom, s.somSuffix)),
                                color = UrgentColor,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                if (d.payment.payToRestaurantSom > 0) s.cashCollectHintWithPay else s.cashCollectHintFeeOnly,
                                fontSize = 12.sp,
                                color = Color(0xFF526B6C),
                            )
                        }
                    } else {
                        Text(s.cardPaidNote, fontSize = 13.sp, color = Color(0xFF526B6C))
                    }

                    HorizontalDivider(color = Color(0xFFE2E8F0))

                    Text(
                        buildAnnotatedString {
                            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = Color(0xFF1E293B))) {
                                append("${s.pickupLabel}: ")
                            }
                            append(d.restaurant.name)
                            append(" · ")
                            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = Color(0xFF1E293B))) {
                                append("${s.dropoffLabel}: ")
                            }
                            append(d.delivery.address)
                        },
                        fontSize = 13.sp,
                        lineHeight = 18.sp,
                        color = Color(0xFF475569),
                    )

                    if (d.arrivedAt != null) {
                        Text(
                            if (noShowLeftSec > 0) s.waitingAtDoor(mmss(noShowLeftSec)) else s.tenMinPassed,
                            color = if (noShowLeftSec > 0) WarnColor else UrgentColor,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    d.deliverBlockedReason?.let {
                        Text(it, color = WarnColor, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (!targetPhone.isNullOrBlank()) {
                OutlinedButton(
                    onClick = { dial(context, targetPhone) },
                    shape = RoundedCornerShape(50),
                    border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                    colors = ButtonDefaults.outlinedButtonColors(containerColor = Color.White, contentColor = Color(0xFF0F172A)),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 9.dp),
                ) {
                    Icon(Icons.Filled.Call, null, Modifier.size(16.dp), tint = Color(0xFF087F5B))
                    Spacer(Modifier.size(6.dp))
                    Text(targetPhone, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
            } else {
                Spacer(Modifier.size(1.dp))
            }
            OtherMapButton(map = targetMap, lat = targetLat, lng = targetLng, s = s, context = context, pill = true)
        }

        if (primaryAction != null) {
            val enabled = !busy && (primaryAction != DeliveryAction.DELIVERED || d.deliverBlockedReason == null)
            Button(
                onClick = {
                    if (primaryAction == DeliveryAction.DELIVERED || (primaryAction == DeliveryAction.PICKED_UP && d.handoverCodeNeeded)) confirm = primaryAction
                    else onAction(primaryAction)
                },
                enabled = enabled,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF087F5B), contentColor = Color.White),
                modifier = Modifier.fillMaxWidth().height(50.dp),
            ) {
                if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                else Text(actionLabel(primaryAction, s), fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
            }
        }

        if (secondaryDelivered) {
            val enabled = !busy && d.deliverBlockedReason == null
            OutlinedButton(
                onClick = { confirm = DeliveryAction.DELIVERED },
                enabled = enabled,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.2.dp, Color(0xFF087F5B)),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(0xFF087F5B)),
                modifier = Modifier.fillMaxWidth().height(46.dp),
            ) {
                Text(actionLabel(DeliveryAction.DELIVERED, s), fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
        }

        if (secondaryNoShow) {
            val enabled = !busy && noShowLeftSec <= 0
            OutlinedButton(
                onClick = { confirm = DeliveryAction.NO_SHOW },
                enabled = enabled,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor),
                border = BorderStroke(1.2.dp, if (enabled) UrgentColor else NeutralColor.copy(alpha = 0.4f)),
                modifier = Modifier.fillMaxWidth().height(46.dp),
            ) {
                Text(
                    if (noShowLeftSec > 0) s.noShowLockedBtn(mmss(noShowLeftSec)) else actionLabel(DeliveryAction.NO_SHOW, s),
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Bold,
                )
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
        shape = RoundedCornerShape(18.dp),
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

            if (d.payment.method == "CASH") {
                Box(Modifier.fillMaxWidth().background(UrgentColor.copy(alpha = 0.12f), RoundedCornerShape(12.dp)).padding(12.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (d.payment.payToRestaurantSom > 0) {
                            Text(
                                s.cashPayRestTitle(som(d.payment.payToRestaurantSom, s.somSuffix)),
                                color = WarnColor,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Text(
                            s.cashCollectTitle(som(d.payment.collectFromCustomerSom, s.somSuffix)),
                            color = UrgentColor,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            if (d.payment.payToRestaurantSom > 0) s.cashCollectHintWithPay else s.cashCollectHintFeeOnly,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            } else {
                Text(
                    s.cardPaidActiveNote(som(d.courierSom, s.somSuffix)),
                    color = OkColor,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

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
    pill: Boolean = false,
) {
    if (map == null && (lat == null || lng == null)) return
    var menuOpen by remember { mutableStateOf(false) }
    val labelText = when {
        map != null && pill -> "${s.mapOtherApps} ▾"
        map != null -> s.mapOtherApps
        else -> s.genericMap
    }
    Box {
        OutlinedButton(
            onClick = {
                if (map != null) menuOpen = true
                else openUrl(context, "geo:$lat,$lng?q=$lat,$lng", s)
            },
            shape = RoundedCornerShape(if (pill) 50 else 10),
            border = BorderStroke(1.dp, if (pill) Color(0xFFCBD5E1) else MaterialTheme.colorScheme.outline),
            colors = if (pill) ButtonDefaults.outlinedButtonColors(containerColor = Color.White, contentColor = Color(0xFF0F172A)) else ButtonDefaults.outlinedButtonColors(),
            contentPadding = if (pill) PaddingValues(horizontal = 14.dp, vertical = 9.dp) else ButtonDefaults.ContentPadding,
        ) {
            Icon(Icons.Filled.Map, null, Modifier.size(if (pill) 16.dp else 17.dp), tint = if (pill) Color(0xFF087F5B) else Color.Unspecified)
            Spacer(Modifier.size(if (pill) 6.dp else 5.dp))
            Text(labelText, fontSize = if (pill) 13.sp else 14.sp, fontWeight = if (pill) FontWeight.SemiBold else FontWeight.Medium, maxLines = 1)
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
