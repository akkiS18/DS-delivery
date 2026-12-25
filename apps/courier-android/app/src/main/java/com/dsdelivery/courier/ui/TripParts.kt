package com.dsdelivery.courier.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

val DsCream = Color(0xFFFFF4CC)

/**
 * A sheet whose buttons never scroll away: only [body] scrolls when the phone is small. Without [maxHeight] (inside a list) nothing scrolls here.
 */
@Composable
internal fun PinnedSheet(maxHeight: Dp?, body: @Composable ColumnScope.() -> Unit, footer: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().then(if (maxHeight != null) Modifier.heightIn(max = maxHeight) else Modifier),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column(
            if (maxHeight != null) Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()) else Modifier,
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = body,
        )
        footer()
    }
}

/** Seconds left to answer an offer. */
@Composable
internal fun OfferTimer(expiresAt: String, clockOffsetMs: Long) {
    val endMs = remember(expiresAt) { runCatching { java.time.Instant.parse(expiresAt).toEpochMilli() }.getOrDefault(0L) }
    var leftSec by remember(endMs, clockOffsetMs) { mutableStateOf(((endMs - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0)) }
    LaunchedEffect(endMs, clockOffsetMs) {
        while (true) {
            leftSec = ((endMs - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0)
            delay(1000)
        }
    }
    Box(Modifier.background(UrgentColor, RoundedCornerShape(50)).padding(horizontal = 16.dp, vertical = 6.dp)) {
        Text(mmss(leftSec), color = Color.White, style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.ExtraBold)
    }
}

/** One end of the trip: dark dot = restaurant, gold = customer. */
@Composable
internal fun StopRow(customer: Boolean, title: String, note: String?, maxLines: Int = 2) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(
            Modifier.padding(top = 5.dp).size(14.dp).background(if (customer) DsGold else DsEmerald, CircleShape)
                .border(3.dp, if (customer) DsInk else DsEmerald, CircleShape),
        )
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
            if (!note.isNullOrBlank()) Text(note, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** What passes through the courier's hands. [atDoor]: the food is already paid for, so only the customer's sum is left, in big figures. */
@Composable
internal fun MoneyBox(m: TripMoney, atDoor: Boolean, s: CourierStrings) {
    if (!m.hasCash) {
        Text(s.cardPaidNote, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
    } else {
        Column(
            Modifier.fillMaxWidth().background(DsCream, RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (atDoor) {
                Text(s.takeFromCustomer, style = MaterialTheme.typography.bodyMedium, color = DsInk)
                Text(som(m.fromCustomerSom, s.somSuffix), fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.ExtraBold, color = DsInk, maxLines = 1)
            } else {
                if (m.toRestaurantSom > 0) {
                    MoneyRow(s.payRestaurant, som(m.toRestaurantSom, s.somSuffix))
                    HorizontalDivider(color = Color(0xFFE5D48F))
                }
                MoneyRow(s.takeFromCustomer, som(m.fromCustomerSom, s.somSuffix))
            }
            Text(
                if (m.toRestaurantSom > 0) s.foodPlusWay(som(m.toRestaurantSom, s.somSuffix), som(m.waySom, s.somSuffix)) else s.foodPaidOnlyWay,
                style = MaterialTheme.typography.bodyMedium, color = DsInk,
            )
        }
    }
}

@Composable
private fun MoneyRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = DsInk, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyLarge.copy(fontFeatureSettings = "tnum"), fontWeight = FontWeight.ExtraBold, color = DsInk)
    }
}

/** Four strokes: on the way to the restaurant, food taken, at the door, handed over. The status text says the same in words. */
@Composable
internal fun StepBar(step: Int) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (i in 1..4) {
            Box(
                Modifier.weight(1f).heightIn(min = 6.dp)
                    .background(if (i <= step) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline, RoundedCornerShape(50)),
            )
        }
    }
}

@Composable
internal fun RoundAction(icon: ImageVector, label: String, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(48.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape)) {
        Icon(icon, label, tint = MaterialTheme.colorScheme.onPrimaryContainer)
    }
}

/** Over the map while an order is on the way: where to go, how far. */
@Composable
internal fun NavBarOverMap(title: String, stats: RouteStats?, s: CourierStrings, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().background(DsEmerald, RoundedCornerShape(20.dp)).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.weight(1f))
        if (stats != null) {
            Column(horizontalAlignment = Alignment.End) {
                Text(routeDistance(stats.distanceM, s), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold, color = Color.White, maxLines = 1)
                Text(s.etaMinShort(stats.etaMin), style = MaterialTheme.typography.bodyMedium, color = Color.White, textAlign = TextAlign.End, maxLines = 1)
            }
        }
    }
}
