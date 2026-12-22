package com.dsdelivery.admin.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.DeliveryDining
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocalTaxi
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.PriorityHigh
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.AttentionItem
import com.dsdelivery.admin.data.AdminRestaurantDto
import com.dsdelivery.admin.data.Severity
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.AddPhoneAction
import com.dsdelivery.admin.ui.kit.IconAction
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.toneColors
import kotlinx.coroutines.launch

// The order card of DS Admin (mockup approved by the owner on 2026-12-12). Top to bottom: what is wrong (red band), which order and how it is paid,
// where it is now (steps), what was ordered, where it goes, who the customer is. Buttons are icons only.

/** What the buttons of the red band do. [busy] = one of the items is being sent to the server. */
class ProblemActions(
    val fetchedAtMs: Long,
    val busyKey: String?,
    /** Opens the dialer and quiets these items for 15 minutes ("I am on it"). */
    val onCall: (keys: List<String>, phone: String) -> Unit,
    val onQuiet: (keys: List<String>) -> Unit,
    val onResolve: (keys: List<String>) -> Unit,
    /** The screen where this kind is dealt with (Taksi, Tekşiruv), or null. */
    val openLabel: (kind: String) -> String?,
    val onOpen: (kind: String) -> Unit,
    /** The line at the bottom of the screen. */
    val onMessage: (String) -> Unit = {},
)

fun dial(context: Context, phone: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${dialable(phone)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

private fun openMap(context: Context, lat: Double, lng: Double) {
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:$lat,$lng?q=$lat,$lng")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/**
 * [expanded] = every part; otherwise the short form of the orders list (band, header, steps, one line of dishes and address).
 * [onToggle] (the orders list, a finished order on the home screen) opens and closes it by a tap on the header; null = always open.
 */
@Composable
fun OrderCard(
    o: TodayOrderDto,
    problems: List<AttentionItem>,
    actions: ProblemActions,
    nowMs: Long,
    onChat: (TodayOrderDto) -> Unit,
    expanded: Boolean = true,
    onToggle: (() -> Unit)? = null,
    /** Reloads the list after a "Boşqariş" tap; null hides the button. */
    onManaged: (() -> Unit)? = null,
) {
    val tone = problems.firstOrNull()?.let { if (it.severity == Severity.CRITICAL) Tone.URGENT else Tone.WARN }
    val (fg, bg) = toneColors(tone ?: Tone.NEUTRAL)
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = if (tone != null) bg else colors.surface,
        border = if (tone != null) BorderStroke(2.dp, fg) else BorderStroke(1.dp, colors.outline),
    ) {
        Column {
            if (tone != null) ProblemBand(problems, actions, nowMs, fg, o.customer.phone)
            Column(if (onToggle != null) Modifier.clickable(onClick = onToggle) else Modifier) {
                OrderHeader(o)
                val own = problems.firstOrNull { it.kind != KIND_OFFLINE }
                val age = own?.ageSeconds?.let { it + ((nowMs - actions.fetchedAtMs) / 1000).coerceAtLeast(0) }
                roadOf(o, own?.kind, age, rememberRoadClock(o.stage == "IN_PROGRESS"))?.let {
                    OrderRoad(it, onTint = tone != null, alarm = if (tone != null) fg else UrgentColor, modifier = Modifier.padding(horizontal = 12.dp))
                }
            }
            if (expanded) FullParts(o, tone != null, onChat, actions.onMessage) else ShortPart(o, tone != null, onChat, onToggle, actions.onMessage)
            if (expanded && onManaged != null) ManageOrder(o, onManaged)
        }
    }
}

@Composable
private fun ProblemBand(problems: List<AttentionItem>, actions: ProblemActions, nowMs: Long, color: Color, customerPhone: String?) {
    val ink = MaterialTheme.colorScheme.surface // white on red in the light theme, dark on coral in the dark one
    val main = problems.first()
    val keys = problems.map { it.key }
    val open = problems.filter { !it.acked }.map { it.key }
    val resolvable = problems.filter { it.resolvable }
    val busy = actions.busyKey != null && actions.busyKey in keys
    val age = main.ageSeconds?.let { it + ((nowMs - actions.fetchedAtMs) / 1000).coerceAtLeast(0) }
    // A dish ran out and the customer does not answer: it is the customer who must be called, not the restaurant.
    val callCustomer = main.kind == KIND_SHORTAGE && customerPhone != null && dialable(customerPhone).isNotEmpty()
    val phone = if (callCustomer) customerPhone else problems.firstNotNullOfOrNull { i -> i.restaurant?.phone?.takeIf { dialable(it).isNotEmpty() } }
    val openLabel = actions.openLabel(main.kind)
    val taxi = main.kind == "READY_NO_TAXI" || main.kind == "TAXI_NEEDS_HELP"
    var confirm by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxWidth().background(color).padding(start = 14.dp, end = 12.dp, top = 12.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(if (open.isEmpty()) Icons.Filled.NotificationsOff else Icons.Filled.NotificationsActive, contentDescription = null, tint = ink, modifier = Modifier.size(20.dp))
            Text(main.title, style = MaterialTheme.typography.titleMedium, color = ink, modifier = Modifier.weight(1f))
            if (age != null) Text(waitClock(age), style = MaterialTheme.typography.titleMedium.merge(AmountStyle), color = ink, maxLines = 1)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                problems.drop(1).forEach { p ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (p.kind == KIND_OFFLINE) Icon(Icons.Filled.WifiOff, contentDescription = null, tint = ink, modifier = Modifier.size(16.dp))
                        Text(p.title, style = MaterialTheme.typography.labelMedium, color = ink)
                    }
                }
                problemDetail(main.detail).takeIf { it.isNotEmpty() && problems.size == 1 }?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = ink) }
                if (open.isEmpty()) Text("Jim" + (clockOf(main.snoozeUntil)?.let { ": $it gaça" } ?: ""), style = MaterialTheme.typography.labelMedium, color = ink)
            }
            // The first button is the filled one: what usually solves it (the taxi screen for a taxi problem, a call to the restaurant otherwise).
            if (taxi && openLabel != null) IconAction(Icons.Filled.LocalTaxi, "$openLabel bölimini oçiş", { actions.onOpen(main.kind) }, container = ink, content = color)
            if (phone != null) {
                IconAction(
                    Icons.Filled.Call, if (callCustomer) "Mijozga qönğiroq" else "Restoranga qönğiroq", { actions.onCall(open, phone) }, enabled = !busy,
                    container = if (taxi) Color.Transparent else ink, content = if (taxi) ink else color, border = if (taxi) ink else null,
                )
            }
            if (!taxi && openLabel != null) IconAction(Icons.AutoMirrored.Filled.OpenInNew, "$openLabel bölimini oçiş", { actions.onOpen(main.kind) }, container = Color.Transparent, content = ink, border = ink)
            if (open.isNotEmpty()) IconAction(Icons.Filled.NotificationsOff, "Ovozni öçiriş, 15 daqiqa jim", { actions.onQuiet(open) }, enabled = !busy, container = Color.Transparent, content = ink, border = ink)
            if (resolvable.isNotEmpty()) IconAction(Icons.Filled.Check, "Hal qilindi", { confirm = true }, enabled = !busy, container = Color.Transparent, content = ink, border = ink)
        }
    }
    if (confirm) ResolveDialog(resolvable, onConfirm = { confirm = false; actions.onResolve(resolvable.map { it.key }) }, onDismiss = { confirm = false })
}

/** The same question everywhere "Hal qilindi" is offered. */
@Composable
fun ResolveDialog(items: List<AttentionItem>, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    val what = items.joinToString(" va ") { "«${it.title}»" + (it.orderCode?.let { c -> " (#$c)" } ?: "") }
    ConfirmDialog(
        title = "Hal qilindimi?",
        message = "$what röyxatdan olib taşlanadi va boşqa signal bermaydi. " +
            "Buyurtma holati özgarmaydi. Xuddi şu muammo qayta boşlansa (masalan, yangi buyurtma kutib qolsa), u yana çiqadi.",
        confirmText = "Ha, hal qilindi", onConfirm = onConfirm, onDismiss = onDismiss,
    )
}

@Composable
private fun OrderHeader(o: TodayOrderDto) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 14.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text("#${o.code}", style = MaterialTheme.typography.titleMedium, maxLines = 1)
            Text(o.restaurantName, style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(somText(o.totalSom), style = MaterialTheme.typography.titleMedium.merge(AmountStyle), maxLines = 1)
        PayIcon(o)
    }
}

/** Green notes = cash, blue card = card; the small check = the money is confirmed. */
@Composable
private fun PayIcon(o: TodayOrderDto, small: Boolean = false) {
    val cash = o.paymentMethod == "CASH"
    val paid = !cash && o.paid == true && o.stage != "CANCELLED"
    val (fg, bg) = toneColors(if (o.paymentMethod == null) Tone.NEUTRAL else if (cash) Tone.OK else Tone.INFO)
    val label = payLabel(o.paymentMethod) + if (paid) ", tölangan" else ""
    val size = if (small) 32.dp else 40.dp
    Box(Modifier.size(size).semantics { contentDescription = label }) {
        Box(Modifier.size(size).background(bg, MaterialTheme.shapes.medium), contentAlignment = Alignment.Center) {
            Icon(if (cash) Icons.Filled.Payments else Icons.Filled.CreditCard, contentDescription = null, tint = fg, modifier = Modifier.size(if (small) 18.dp else 22.dp))
        }
        if (paid && !small) {
            Box(
                Modifier.align(Alignment.BottomEnd).offset(4.dp, 4.dp).size(17.dp).background(OkColor, CircleShape).border(2.dp, MaterialTheme.colorScheme.surface, CircleShape),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.surface, modifier = Modifier.size(10.dp)) }
        }
    }
}

@Composable
internal fun Stepper(dots: List<Dot>, onTint: Boolean, modifier: Modifier = Modifier.padding(horizontal = 12.dp)) {
    val colors = MaterialTheme.colorScheme
    Row(
        modifier.fillMaxWidth().background(if (onTint) colors.surface else colors.background, MaterialTheme.shapes.medium).padding(start = 2.dp, end = 2.dp, top = 12.dp, bottom = 10.dp),
    ) {
        dots.forEachIndexed { i, d -> StepColumn(d, first = i == 0, next = dots.getOrNull(i + 1)) }
    }
}

private fun DotState.reached() = this == DotState.DONE || this == DotState.CURRENT || this == DotState.DELIVERED

@Composable
private fun RowScope.StepColumn(d: Dot, first: Boolean, next: Dot?) {
    val colors = MaterialTheme.colorScheme
    val grey = colors.onSurfaceVariant
    val (fill, ring) = when (d.state) {
        DotState.DONE -> colors.primary to colors.primary
        DotState.CURRENT -> colors.surface to colors.primary
        DotState.URGENT -> UrgentColor to UrgentColor
        DotState.CANCELLED -> grey to grey
        DotState.DELIVERED -> OkColor to OkColor
        DotState.FUTURE -> colors.surface to colors.outline
    }
    val text = when (d.state) {
        DotState.CURRENT -> colors.primary
        DotState.URGENT -> UrgentColor
        DotState.DELIVERED -> OkColor
        DotState.FUTURE -> grey
        else -> colors.onSurface
    }
    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f).height(3.dp).background(if (first) Color.Transparent else if (d.state.reached()) colors.primary else colors.outline))
            Box(Modifier.size(24.dp).background(fill, CircleShape).border(2.dp, ring, CircleShape), contentAlignment = Alignment.Center) {
                when (d.state) {
                    DotState.DONE, DotState.DELIVERED -> Icon(Icons.Filled.Check, null, tint = colors.surface, modifier = Modifier.size(15.dp))
                    DotState.URGENT -> Icon(Icons.Filled.PriorityHigh, null, tint = colors.surface, modifier = Modifier.size(15.dp))
                    DotState.CANCELLED -> Icon(Icons.Filled.Close, null, tint = colors.surface, modifier = Modifier.size(15.dp))
                    DotState.CURRENT -> Box(Modifier.size(10.dp).background(colors.primary, CircleShape))
                    DotState.FUTURE -> Unit
                }
            }
            Box(Modifier.weight(1f).height(3.dp).background(if (next == null) Color.Transparent else if (next.state.reached()) colors.primary else colors.outline))
        }
        Text(d.label, style = MaterialTheme.typography.labelSmall, color = text, maxLines = 1, softWrap = false, modifier = Modifier.padding(top = 5.dp))
        Text(d.note, style = MaterialTheme.typography.labelSmall.merge(AmountStyle), color = if (d.state == DotState.URGENT) UrgentColor else grey, maxLines = 1, softWrap = false)
    }
}

@Composable
private fun Line(tinted: Boolean) = HorizontalDivider(Modifier.padding(horizontal = 14.dp), color = if (tinted) MaterialTheme.colorScheme.outline else MaterialTheme.colorScheme.surfaceVariant)

private fun deliveryIcon(mode: String): ImageVector = when (mode) {
    "COURIER" -> Icons.Filled.DeliveryDining
    "SELF" -> Icons.AutoMirrored.Filled.DirectionsWalk
    "PICKUP" -> Icons.Filled.ShoppingBag
    else -> Icons.Filled.LocalTaxi
}

@Composable
private fun IconLine(icon: ImageVector, text: String, main: Boolean = false, color: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
        Text(text, style = if (main) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodySmall, color = if (main) MaterialTheme.colorScheme.onSurface else color)
    }
}

@Composable
private fun FullParts(o: TodayOrderDto, tinted: Boolean, onChat: (TodayOrderDto) -> Unit, onMessage: (String) -> Unit) {
    val context = LocalContext.current
    val colors = MaterialTheme.colorScheme
    val d = o.delivery
    Column(Modifier.padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        o.items.orEmpty().forEach { i ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("${i.quantity}×", style = MaterialTheme.typography.titleSmall.merge(AmountStyle), color = if (tinted) colors.onSurface else colors.primary, modifier = Modifier.width(28.dp))
                Text(i.name, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                Text(somText(i.subtotalSom), style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = colors.onSurfaceVariant, maxLines = 1)
            }
        }
    }
    shortageText(o)?.let { (text, tone) -> Notice(text, tone, Modifier.padding(start = 14.dp, end = 14.dp, bottom = 10.dp)) }
    if (o.stage == "CANCELLED") {
        Line(tinted)
        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            IconLine(Icons.Filled.Info, o.closeReason ?: "Bekor qilindi", color = UrgentColor)
            when {
                o.paymentMethod == "CASH" -> IconLine(Icons.Filled.AccountBalanceWallet, "Naqd: pul olinmagan")
                o.paid == true -> IconLine(Icons.Filled.AccountBalanceWallet, "Karta tölovi kelgan. Qaytariş holati: Pul, «Qaytariş» bölimida")
            }
        }
    }
    Line(tinted)
    Row(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            IconLine(Icons.Filled.Place, if (d.mode == "PICKUP") "Restorandan olib ketadi" else d.address, main = true)
            if (d.roadM != null && d.mode != "PICKUP") IconLine(Icons.Filled.DirectionsCar, "Restorandan ${roadText(d.roadM)} maşina yölida")
            IconLine(deliveryIcon(d.mode), deliverySummary(o))
        }
        if (d.lat != null && d.lng != null && d.mode != "PICKUP") {
            IconAction(Icons.Filled.Map, "Manzilni xaritada oçiş", { openMap(context, d.lat, d.lng) }, container = Color.Transparent, border = colors.outline)
        }
    }
    Line(tinted)
    RestaurantLine(o, onMessage)
    Line(tinted)
    Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 10.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Filled.Person, contentDescription = null, tint = colors.onSurfaceVariant, modifier = Modifier.size(18.dp))
            Column {
                Text(o.customer.name ?: "Ismsiz mijoz", style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${o.customer.earlierOrders + 1}-buyurtmasi", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
        }
        CustomerButtons(o, onChat)
    }
    MoreDetails(o)
}

/** The restaurant is always one tap away; when its number is missing, the same button adds it (owner 2026-12-21). */
@Composable
private fun RestaurantLine(o: TodayOrderDto, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val colors = MaterialTheme.colorScheme
    var added by remember(o.restaurantId, o.restaurantPhone) { mutableStateOf<String?>(null) } // shown until the list is read again
    var editing by remember { mutableStateOf<AdminRestaurantDto?>(null) }
    var busy by remember { mutableStateOf(false) }
    val phone = (added ?: o.restaurantPhone)?.takeIf { dialable(it).isNotEmpty() }
    Row(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Icons.Filled.Storefront, contentDescription = null, tint = colors.onSurfaceVariant, modifier = Modifier.size(18.dp))
        Column(Modifier.weight(1f)) {
            Text(o.restaurantName, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (phone != null) Text(phoneText(phone), style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = colors.onSurfaceVariant, maxLines = 1)
            else Text("Raqam kiritilmagan", style = MaterialTheme.typography.bodySmall, color = WarnColor, maxLines = 1)
        }
        if (phone != null) IconAction(Icons.Filled.Call, "Restoranga qönğiroq", { dial(context, phone) }, container = Color.Transparent, border = colors.outline)
        else if (o.restaurantId != null) AddPhoneAction("Restoran raqamini qöşiş", enabled = !busy) {
            busy = true
            scope.launch {
                // The form saves the address together with the phone, so it starts from what the server has now.
                val all = unwrap(app.repository.restaurants(), onMessage)
                busy = false
                if (all != null) all.restaurants.firstOrNull { it.id == o.restaurantId }?.let { editing = it } ?: onMessage("Restoran topilmadi.")
            }
        }
    }
    editing?.let { r ->
        RestaurantContactDialog(
            name = r.name, phone = r.phone, address = r.address, busy = busy, onDismiss = { editing = null },
            onSave = { address, number ->
                busy = true
                scope.launch {
                    val res = unwrap(app.repository.setRestaurantContact(r.id, address, number), onMessage)
                    busy = false
                    if (res != null) { editing = null; added = number; onMessage("${r.name}: telefon saqlandi.") }
                }
            },
        )
    }
}

@Composable
private fun CustomerButtons(o: TodayOrderDto, onChat: (TodayOrderDto) -> Unit) {
    val context = LocalContext.current
    val phone = o.customer.phone?.takeIf { dialable(it).isNotEmpty() }
    if (phone != null) IconAction(Icons.Filled.Call, "Mijozga qönğiroq", { dial(context, phone) })
    IconAction(Icons.AutoMirrored.Filled.Chat, "Mijozga çatda yoziş", { onChat(o) })
}

@Composable
private fun ShortPart(o: TodayOrderDto, tinted: Boolean, onChat: (TodayOrderDto) -> Unit, onToggle: (() -> Unit)?, onMessage: (String) -> Unit) {
    Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 10.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(Modifier.weight(1f).heightIn(min = 48.dp).then(if (onToggle != null) Modifier.clickable(onClick = onToggle) else Modifier), verticalArrangement = Arrangement.Center) {
            Text(dishesLine(o), style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                if (o.delivery.mode == "PICKUP") "Restorandan olib ketadi" else o.delivery.address + (o.delivery.roadM?.let { " • ${roadText(it)}" } ?: ""),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        CustomerButtons(o, onChat)
    }
    Line(tinted)
    RestaurantLine(o, onMessage)
}

/** What is rarely needed, closed by default: the phone as text, the channel, every recorded event with its time, the rating. */
@Composable
private fun MoreDetails(o: TodayOrderDto) {
    var open by rememberSaveable(o.code) { mutableStateOf(false) }
    val grey = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().clickable { open = !open }.heightIn(min = 48.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (open) "Yopiş" else "Batafsil", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
            Icon(if (open) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
        }
        if (open) Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val c = o.customer
            c.phone?.let { Small("Telefon: $it") }
            Small("Qayerdan: ${channelLabel(c.channel)}")
            c.telegramUserId?.let { Small("Telegram ID: $it") }
            Small("Tölov: ${payLabel(o.paymentMethod)}")
            eventLines(o.steps).forEach { (at, text) ->
                Row {
                    Text(at, style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = grey, modifier = Modifier.width(52.dp))
                    Text(text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                }
            }
            if (o.stage == "DELIVERED") {
                Small(clockOf(o.delivery.customerReceivedAt)?.let { "Mijoz «Oldim» bosgan: $it" } ?: "Mijoz «Oldim» bosmagan")
                Small(o.rating?.let { "Baho: $it / 5" } ?: "Baho qöyilmagan")
            }
            if (o.tickets > 0) Small("Murojaatlar: ${o.tickets} ta")
        }
    }
}

@Composable
private fun Small(text: String) = Text(text, style = MaterialTheme.typography.bodySmall)

/** Finished orders, one line each, in one framed list. A tap on a row opens that order's full card in its place. */
@Composable
fun FinishedRow(o: TodayOrderDto, onClick: () -> Unit) {
    val ok = o.stage == "DELIVERED"
    val (fg, bg) = toneColors(if (ok) Tone.OK else Tone.NEUTRAL)
    val colors = MaterialTheme.colorScheme
    Surface(onClick = onClick, modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium, color = colors.surface, border = BorderStroke(1.dp, colors.outline)) {
        Row(Modifier.heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(28.dp).background(bg, CircleShape), contentAlignment = Alignment.Center) {
                Icon(if (ok) Icons.Filled.Check else Icons.Filled.Close, contentDescription = if (ok) "Yetkazildi" else "Bekor", tint = fg, modifier = Modifier.size(16.dp))
            }
            Column(Modifier.weight(1f)) {
                Text("#${o.code} · ${o.restaurantName}", style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(finishedLine(o), style = MaterialTheme.typography.bodySmall, color = if (ok) colors.onSurfaceVariant else UrgentColor, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(
                somText(o.totalSom), maxLines = 1, color = if (ok) colors.onSurface else colors.onSurfaceVariant,
                style = MaterialTheme.typography.titleSmall.merge(AmountStyle).copy(textDecoration = if (ok) null else TextDecoration.LineThrough),
            )
            PayIcon(o, small = true)
        }
    }
}
