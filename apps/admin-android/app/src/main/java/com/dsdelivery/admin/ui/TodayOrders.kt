package com.dsdelivery.admin.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip

// DS Admin "Bugun": today's orders. A short card per order; a tap opens the details in place (customer, channel, dishes, delivery, steps).

fun stageLabel(stage: String): Pair<String, Tone> = when (stage) {
    "DELIVERED" -> "Yetkazildi" to Tone.OK
    "CANCELLED" -> "Bekor" to Tone.NEUTRAL
    else -> "Jarayonda" to Tone.INFO
}

fun channelLabel(channel: String): String = when (channel) {
    "TELEGRAM" -> "Telegram (Mini App)"
    "APP" -> "Ilova (Android)"
    "APP_OR_TELEGRAM" -> "Ilova yoki Telegram (hisob ulangan)"
    else -> channel
}

fun payLabel(method: String?): String = when (method) {
    "CASH" -> "naqd"
    "CARD" -> "karta"
    "CARD_MANUAL" -> "karta (restoran tekşiradi)"
    else -> "tölov yöq"
}

fun deliveryModeLabel(mode: String): String = when (mode) {
    "TAXI" -> "Taksi"
    "SELF" -> "Restoran özi yetkazadi"
    "PICKUP" -> "Mijoz özi olib ketadi"
    "COURIER" -> "DS Kuryer"
    else -> mode
}

/** One line under the order: who delivered it, or where it is now. */
fun deliverySummary(o: TodayOrderDto): String {
    val d = o.delivery
    val time = clockOf(d.deliveredAt)?.let { " $it" } ?: ""
    return when {
        d.confirmedBy == "TAXI" -> "${d.taxiCompany ?: "Taksi"} yetkazdi$time"
        d.confirmedBy == "RESTAURANT" && d.mode == "PICKUP" -> "Mijoz olib ketdi$time"
        d.confirmedBy == "RESTAURANT" -> "Restoran özi yetkazdi$time"
        o.stage == "CANCELLED" -> deliveryModeLabel(d.mode)
        d.mode == "TAXI" && d.taxiCompany != null -> "Taksi: ${d.taxiCompany}"
        else -> deliveryModeLabel(d.mode)
    }
}

@Composable
fun TodayOrderCard(o: TodayOrderDto, expanded: Boolean, onToggle: () -> Unit) {
    val (stageText, tone) = stageLabel(o.stage)
    AdminCard(onClick = onToggle) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(o.code, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
            StatusChip(stageText, tone)
        }
        Text("${o.restaurantName} · ${clockOf(o.createdAt) ?: ""}", style = MaterialTheme.typography.bodyMedium)
        Text(
            "${somText(o.totalSom)} · ${payLabel(o.paymentMethod)}",
            style = MaterialTheme.typography.bodyLarge.merge(AmountStyle),
        )
        Text(
            "${o.customer.name ?: "Ismsiz mijoz"} · ${channelLabel(o.customer.channel)}",
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(deliverySummary(o), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (expanded) TodayOrderDetails(o)
        else Text("Batafsil uçun bosing", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
    }
}

@Composable
private fun Block(title: String) {
    HorizontalDivider(Modifier.padding(vertical = 4.dp), color = MaterialTheme.colorScheme.outline)
    Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Line(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium)

@Composable
private fun TodayOrderDetails(o: TodayOrderDto) {
    val context = LocalContext.current
    val c = o.customer
    val d = o.delivery

    Block("Mijoz")
    Line(c.name ?: "Ismsiz mijoz")
    c.phone?.let { Line(it) }
    Line("Qayerdan: ${channelLabel(c.channel)}")
    c.telegramUserId?.let { Line("Telegram ID: $it") }
    Line(if (c.earlierOrders == 0) "Birinçi buyurtmasi" else "Avval ${c.earlierOrders} ta buyurtma bergan")
    c.phone?.let { phone ->
        SecondaryButton("Mijozga qönğiroq qiliş", onClick = {
            runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${dialable(phone)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        })
    }

    Block("Taomlar")
    o.items.orEmpty().forEach { i ->
        Row {
            Text("${i.quantity} × ${i.name}", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            Text(somText(i.subtotalSom), style = MaterialTheme.typography.bodyMedium.merge(AmountStyle))
        }
    }
    Row {
        Text("Jami (${payLabel(o.paymentMethod)})", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
        Text(somText(o.totalSom), style = MaterialTheme.typography.titleSmall.merge(AmountStyle))
    }

    Block("Yetkazib beriş")
    Line(deliveryModeLabel(d.mode) + (d.taxiCompany?.takeIf { d.mode == "TAXI" }?.let { ": $it" } ?: ""))
    Line("Manzil: ${d.address}")
    Line(
        when (d.confirmedBy) {
            "TAXI" -> "Taksi operatori «yetkazildi» deb tasdiqlagan ${clockOf(d.deliveredAt) ?: ""}".trim()
            "RESTAURANT" -> "Restoran topşirildi deb tasdiqlagan ${clockOf(d.deliveredAt) ?: ""}".trim()
            else -> "Topşiriş hali tasdiqlanmagan"
        },
    )
    Line(clockOf(d.customerReceivedAt)?.let { "Mijoz «Oldim» bosgan $it" } ?: "Mijoz «Oldim» bosmagan")
    if (d.lat != null && d.lng != null) {
        SecondaryButton("Manzilni xaritada oçiş", onClick = {
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:${d.lat},${d.lng}?q=${d.lat},${d.lng}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        })
    }

    Block("Qadamlar")
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        o.steps.orEmpty().forEach { s ->
            Row {
                Text(clockOf(s.at) ?: "", style = MaterialTheme.typography.bodyMedium.merge(AmountStyle), modifier = Modifier.width(56.dp))
                Text(s.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            }
        }
    }

    Block("Boşqa")
    Line(o.rating?.let { "Baho: $it / 5" } ?: "Baho qöyilmagan")
    Line(if (o.tickets > 0) "Murojaatlar: ${o.tickets} ta" else "Murojaat yöq")
}
