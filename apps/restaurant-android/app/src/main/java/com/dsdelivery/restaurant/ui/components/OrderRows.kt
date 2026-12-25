package com.dsdelivery.restaurant.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.restaurant.data.model.CourierDeliveryStatus
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.OrderAction
import com.dsdelivery.restaurant.data.model.OrderStatus
import com.dsdelivery.restaurant.data.model.TaxiStage
import com.dsdelivery.restaurant.data.model.Urgency
import com.dsdelivery.restaurant.data.model.ageMinutes
import com.dsdelivery.restaurant.data.model.formatClock
import com.dsdelivery.restaurant.data.model.urgencyOf
import com.dsdelivery.restaurant.ui.theme.AcceptBlue
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.CanvasGrey
import com.dsdelivery.restaurant.ui.theme.CookingBlue
import com.dsdelivery.restaurant.ui.theme.DividerLine
import com.dsdelivery.restaurant.ui.theme.ErrorBg
import com.dsdelivery.restaurant.ui.theme.ErrorText
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.InkSoft
import com.dsdelivery.restaurant.ui.theme.NewOrderBg
import com.dsdelivery.restaurant.ui.theme.SuccessGreen
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import com.dsdelivery.restaurant.ui.theme.WarningText

private val DEAD = setOf(
    OrderStatus.RESTAURANT_REJECTED, OrderStatus.RESTAURANT_EXPIRED, OrderStatus.PAYMENT_EXPIRED,
    OrderStatus.CUSTOMER_CANCELLED, OrderStatus.CANCELLED, OrderStatus.FAILED
)

/** The kitchen has not answered this order yet: it gets the big blue card. */
val Order.isFresh: Boolean get() = needsPrepChoice || status == OrderStatus.WAITING_RESTAURANT

private val Order.sum: String get() = formattedTotal.removeSuffix("so‘m").trim()

/** "2× Osh, 1× Choy"; a dish that ran out is struck through while the customer decides. */
private fun dishesText(order: Order) = buildAnnotatedString {
    val gone = order.shortage?.takeIf { it.open }?.missing.orEmpty().mapNotNull { it.itemId }.toSet()
    if (order.items.isEmpty()) append("${order.itemsCount} ta mahsulot")
    order.items.forEachIndexed { i, item ->
        if (i > 0) append(", ")
        val text = "${item.quantity}× ${item.name}"
        if (item.id != null && item.id in gone) withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { append(text) } else append(text)
    }
}

private class Note(val text: String, val color: Color)

/** What stands under the dishes: a problem first, then the cash to take and who carries the order. Empty most of the time. */
private fun notesOf(order: Order, withDelivery: Boolean): List<Note> = buildList {
    attentionLine(order.attention)?.let { add(Note(it, WarningText)) }
    if (order.status == OrderStatus.PREPARING || order.status == OrderStatus.READY) cashDueText(order)?.let { add(Note(it, InkSoft)) }
    if (order.walkOk && order.status in setOf(OrderStatus.PREPARING, OrderStatus.READY)) {
        add(Note(listOfNotNull(if (order.selfDelivery) "O‘zimiz yetkazamiz" else "Mijoz piyoda olib borishga rozi", order.addressText?.takeIf { it.isNotBlank() }).joinToString(": "), InkSoft))
    }
    if (withDelivery && order.pickup && order.status != OrderStatus.COMPLETED) add(Note("Mijoz o‘zi olib ketadi", InkSoft))
    val courier = order.courier
    if (courier != null || order.isCourier) {
        val s = courier?.status ?: CourierDeliveryStatus.SEARCHING
        val bad = s == CourierDeliveryStatus.NO_SHOW || s == CourierDeliveryStatus.CANCELLED || s == CourierDeliveryStatus.LOST
        add(Note(courierLine(s, courier), if (bad) ErrorText else InkSoft))
    } else order.taxiStage?.let { stage ->
        add(Note("Taksi: ${taxiStageText(stage)}" + (order.taxiCompanyName?.let { " • $it" } ?: ""), if (stage == TaxiStage.NEEDS_HELP) ErrorText else InkSoft))
    }
}

@Composable
private fun Notes(notes: List<Note>) = notes.forEach { Text(it.text, fontSize = 14.sp, lineHeight = 19.sp, fontWeight = FontWeight.Medium, color = it.color, maxLines = 3, overflow = TextOverflow.Ellipsis) }

/** A new order: photo, dishes, sum, how it is paid, and one wide button. */
@Composable
fun NewOrderCard(
    order: Order, nowElapsed: State<Long>, photoOf: (dish: String) -> String?, onClick: () -> Unit,
    onAcknowledge: (() -> Unit)?, busy: Boolean, onShortage: (() -> Unit)?, onWithdraw: (() -> Unit)?, modifier: Modifier = Modifier
) {
    Surface(onClick = onClick, color = NewOrderBg, shape = RoundedCornerShape(20.dp), modifier = modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 5.dp)) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                DishPhoto(order.items.firstNotNullOfOrNull { photoOf(it.name) }, 70.dp, RoundedCornerShape(14.dp))
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(order.orderNumberDisplay, fontSize = 18.sp, lineHeight = 23.sp, fontWeight = FontWeight.Bold, color = Ink, modifier = Modifier.weight(1f))
                        Text(order.sum, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Ink)
                    }
                    Text(dishesText(order), fontSize = 17.sp, lineHeight = 23.sp, fontWeight = FontWeight.Medium, color = Ink)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        PayTag(cash = order.paymentMethod == "CASH")
                        // The longer nobody answers, the louder the time.
                        val age = ageMinutes(order.createdAtMillis, order.clock, nowElapsed.value)
                        val urgency = if (order.waitsForCustomer) Urgency.CALM else urgencyOf(age)
                        val how = when { order.pickup -> "Olib ketadi"; order.isCourier -> "Kuryer"; else -> "Taksi" }
                        Text(
                            listOfNotNull(order.createdAtMillis?.let(::formatClock), age?.takeIf { urgency != Urgency.CALM }?.let { "$it daq" }, how).joinToString(" · "),
                            fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp),
                            fontWeight = if (urgency == Urgency.CALM) FontWeight.Normal else FontWeight.Bold,
                            color = when (urgency) { Urgency.CALM -> TextSecondary; Urgency.SOON -> WarningText; Urgency.LATE -> ErrorText }
                        )
                    }
                }
            }
            Notes(notesOf(order, withDelivery = false))
            order.shortage?.takeIf { it.open || !it.seen }?.let { ShortagePanel(it, order.clock, nowElapsed, onWithdraw = onWithdraw, busy = busy) }
            if (order.status == OrderStatus.PREPARING && onAcknowledge != null) {
                Button(onClick = onAcknowledge, enabled = !busy, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = AcceptBlue), modifier = Modifier.fillMaxWidth().height(48.dp)) {
                    Text("Qabul qildim", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                }
                if (onShortage != null && order.canAskShortage) {
                    TextButton(onClick = onShortage, enabled = !busy, modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp)) { Text("Bitta taom tugagan", color = WarningText, fontWeight = FontWeight.Bold) }
                }
            }
        }
    }
}

/** Any other order: one row with a round mark (minutes on the stove, a tick when ready), and its next step when there is one. */
@Composable
fun OrderRow(
    order: Order, nowElapsed: State<Long>, onClick: () -> Unit, onReady: (() -> Unit)?, onDelivered: (() -> Unit)?, busy: Boolean,
    onWithdraw: (() -> Unit)?, modifier: Modifier = Modifier
) {
    val cooking = order.status == OrderStatus.PREPARING
    val color = when {
        cooking -> CookingBlue
        order.status == OrderStatus.READY -> SuccessGreen
        order.status in DEAD || order.status == OrderStatus.CANCELLATION_REQUESTED -> ErrorText
        order.status == OrderStatus.PAYMENT_PENDING || order.status == OrderStatus.WAITING_CUSTOMER_CONSENT -> WarningText
        else -> TextSecondary
    }
    Row(modifier = modifier.fillMaxWidth().clickable(onClick = onClick).padding(start = 14.dp), verticalAlignment = Alignment.Top) {
        Box(modifier = Modifier.padding(top = 10.dp)) { OrderMark(order, nowElapsed, color) }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Column(modifier = Modifier.heightIn(min = 71.dp).padding(end = 14.dp, top = 10.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(order.orderNumberDisplay, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink)
                    Text(
                        if (cooking) "Pishmoqda" else order.status.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = color,
                        maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = 8.dp)
                    )
                    Text(order.sum, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                }
                Row(verticalAlignment = Alignment.Top) {
                    Text(dishesText(order), fontSize = 15.sp, lineHeight = 21.sp, color = if (cooking) Ink else TextSecondary, maxLines = if (cooking) 6 else 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 8.dp))
                    PayTag(cash = order.paymentMethod == "CASH")
                }
                Notes(notesOf(order, withDelivery = true))
                order.shortage?.takeIf { it.open || !it.seen }?.let { ShortagePanel(it, order.clock, nowElapsed, onWithdraw = onWithdraw, busy = busy) }
                if (onReady != null && cooking && OrderAction.MARK_READY in order.allowedActions) StepButton("Tayyor", busy, onReady)
                // Nobody else can confirm walking delivery or pickup, so the restaurant does.
                if (onDelivered != null && (OrderAction.SELF_DELIVERED in order.allowedActions || OrderAction.PICKED_UP in order.allowedActions)) {
                    StepButton(if (order.pickup) "Mijozga berildi" else "Yetkazildi", busy, onDelivered)
                }
            }
            HorizontalDivider(color = DividerLine)
        }
    }
}

@Composable
private fun StepButton(text: String, busy: Boolean, onClick: () -> Unit) {
    Button(onClick = onClick, enabled = !busy, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen), modifier = Modifier.fillMaxWidth().height(48.dp)) {
        Text(text, fontSize = 16.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun OrderMark(order: Order, nowElapsed: State<Long>, color: Color) {
    val cooking = order.status == OrderStatus.PREPARING
    val solid = cooking || order.status == OrderStatus.READY
    val dead = order.status in DEAD
    Avatar(color = when { solid -> color; dead -> ErrorBg; else -> CanvasGrey }, size = 52.dp) {
        // Minutes since the kitchen started: what has really passed, not a promise.
        val minutes = if (cooking) ageMinutes(order.prep?.startedAtMillis ?: order.createdAtMillis, order.clock, nowElapsed.value) else null
        if (minutes != null) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (minutes < 100) minutes.toString() else (minutes / 60).toString(), fontSize = 18.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold, color = Color.White)
                Text(if (minutes < 100) "daq" else "soat", fontSize = 13.sp, lineHeight = 15.sp, color = Color.White)
            }
        } else {
            Icon(
                when { dead -> Icons.Default.Close; order.status == OrderStatus.READY || order.status == OrderStatus.COMPLETED -> Icons.Default.Check; else -> Icons.Default.Schedule },
                contentDescription = null, tint = if (solid) Color.White else if (dead) ErrorText else InkSoft, modifier = Modifier.size(26.dp)
            )
        }
    }
}

/** One circle of the row under the title, like a story in Telegram: the count of a tab, coloured while it is not empty. */
@Composable
fun StatusCircle(label: String, count: Int, color: Color?, selected: Boolean, locked: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val lit = count > 0 && color != null
    val ring = if (lit) color!! else if (selected) BrandPrimary else Color(0xFFC9D5D2)
    Column(
        modifier = modifier.clip(RoundedCornerShape(16.dp)).selectable(selected = selected, role = Role.Tab, onClick = onClick)
            .semantics { contentDescription = if (locked) "$label, kod bilan ochiladi" else "$label, $count ta" }.padding(vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(modifier = Modifier.size(60.dp).border(3.dp, ring, CircleShape), contentAlignment = Alignment.Center) {
            Box(modifier = Modifier.size(48.dp).clip(CircleShape).background(if (lit) color!! else Color(0xFFE6EDEB)), contentAlignment = Alignment.Center) {
                if (locked) Icon(Icons.Outlined.Lock, contentDescription = null, tint = InkSoft, modifier = Modifier.size(22.dp))
                else Text(if (count > 99) "99+" else count.toString(), fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = if (lit) Color.White else InkSoft)
            }
        }
        Spacer(Modifier.height(5.dp))
        Text(label, fontSize = 13.sp, lineHeight = 17.sp, maxLines = 1, fontWeight = if (selected) FontWeight.ExtraBold else FontWeight.Medium, color = if (selected) Ink else TextSecondary)
        Box(modifier = Modifier.padding(top = 3.dp).width(22.dp).height(3.dp).clip(CircleShape).background(if (selected) BrandPrimary else Color.Transparent))
    }
}
