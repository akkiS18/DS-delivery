package com.dsdelivery.courier.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.data.DeliveryAction
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.data.MapLinksDto
import kotlinx.coroutines.delay

/** Active delivery card: 3-step flow ("Taomni oldim" -> "Manzilga yetdim" -> "Yetkazildi (GPS)" / "Mijoz olmadi (GPS)"). */
@Composable
fun DeliveryCard(
    d: DeliveryDto,
    clockOffsetMs: Long,
    busy: Boolean,
    onAction: (String) -> Unit,
) {
    val look = statusLook(d.status)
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

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("#${d.orderCode}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                if (d.isTest) {
                    Chip("SINOV", NeutralColor)
                    Spacer(Modifier.size(6.dp))
                }
                Chip(look.label, tone)
            }

            PlaceBlock(
                title = "Olib ketiş",
                name = d.restaurant.name,
                address = d.restaurant.address,
                phone = d.restaurant.phone,
                map = d.restaurant.map,
                lat = d.restaurant.lat,
                lng = d.restaurant.lng,
                context = context,
            )

            PlaceBlock(
                title = "Yetkaziş",
                name = null,
                address = d.delivery.address,
                phone = d.delivery.customerPhone,
                map = d.delivery.map,
                lat = d.delivery.lat,
                lng = d.delivery.lng,
                context = context,
            )

            val foodText = when {
                d.food.ready -> "Taom: TAYYOR" + (clockOf(d.food.readyAt)?.let { " ($it)" } ?: "")
                else -> "Taom: tayyorlanmoqda"
            }
            Text(foodText, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, color = if (d.food.ready) OkColor else MaterialTheme.colorScheme.onSurface)

            if (d.payment.method == "CASH") {
                Box(Modifier.fillMaxWidth().background(UrgentColor.copy(alpha = 0.12f), RoundedCornerShape(10.dp)).padding(10.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            "NAQD: mijozdan ${som(d.payment.collectFromCustomerSom)} oling",
                            color = UrgentColor,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "Restoranga pul bermaysiz: naqd pulni keyin adminga topşirasiz.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            } else {
                Text(
                    "Karta bilan tölangan — mijozdan pul olinmaydi. Sizga: ${som(d.courierSom)}",
                    color = OkColor,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            d.deliverBlockedReason?.let { Text(it, color = WarnColor, style = MaterialTheme.typography.bodyMedium) }

            if (d.arrivedAt != null) {
                Text(
                    if (noShowLeftSec > 0) "Manzilda kutilyapti • «Mijoz olmadi» ${mmss(noShowLeftSec)} dan keyin oçiladi"
                    else "10 daqiqa ötdi: mijoz çiqmasa «Mijoz olmadi»ni bosing.",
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
                                onClick = { onAction(action) },
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth().height(56.dp),
                            ) {
                                if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                                else Text(actionLabel(action))
                            }
                        }
                        DeliveryAction.ARRIVED -> {
                            OutlinedButton(
                                onClick = { onAction(action) },
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth().height(50.dp),
                            ) {
                                Text(actionLabel(action))
                            }
                        }
                        DeliveryAction.DELIVERED -> {
                            val enabled = !busy && d.deliverBlockedReason == null
                            Button(
                                onClick = { confirm = action },
                                enabled = enabled,
                                colors = ButtonDefaults.buttonColors(containerColor = OkColor, contentColor = Color.White),
                                modifier = Modifier.fillMaxWidth().height(58.dp),
                            ) {
                                if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                                else Text(actionLabel(action))
                            }
                        }
                        DeliveryAction.NO_SHOW -> {
                            val enabled = !busy && noShowLeftSec <= 0
                            OutlinedButton(
                                onClick = { confirm = action },
                                enabled = enabled,
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor),
                                border = BorderStroke(1.5.dp, if (enabled) UrgentColor else NeutralColor.copy(alpha = 0.4f)),
                                modifier = Modifier.fillMaxWidth().height(50.dp),
                            ) {
                                Text(if (noShowLeftSec > 0) "Mijoz olmadi (${mmss(noShowLeftSec)})" else actionLabel(action))
                            }
                        }
                    }
                }
            }
        }
    }

    confirm?.let { action ->
        val (title, body, okText) = if (action == DeliveryAction.DELIVERED) {
            Triple("Yetkazildimi?", "Taom mijozga topşirildimi? GPS joylaşuvingiz yoziladi.", "Ha, yetkazildi")
        } else {
            Triple(
                "Mijoz olmadimi?",
                if (d.payment.method == "CASH") "Buyurtma bekor qilinadi, mijozga ogohlantiriş yoziladi. Taomni restoranga qaytaring."
                else "Buyurtma bekor qilinadi va mijozga ogohlantiriş yoziladi.",
                "Ha, mijoz olmadi",
            )
        }
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(title) },
            text = { Text(body) },
            confirmButton = { TextButton(onClick = { confirm = null; onAction(action) }) { Text(okText) } },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Ortga") } },
        )
    }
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
    context: Context,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        if (name != null) Text(name, style = MaterialTheme.typography.titleMedium)
        Text(address ?: "Manzil kiritilmagan", style = MaterialTheme.typography.bodyLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
            if (!phone.isNullOrBlank()) {
                OutlinedButton(onClick = { dial(context, phone) }) {
                    Icon(Icons.Filled.Call, null, Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text(phone, style = MaterialTheme.typography.bodyMedium)
                }
            }
            if (map != null) {
                OutlinedButton(onClick = { openUrl(context, map.yandex) }) {
                    Icon(Icons.Filled.Map, null, Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("Yandex xarita", style = MaterialTheme.typography.bodyMedium)
                }
                OutlinedButton(onClick = { openUrl(context, map.google) }) {
                    Icon(Icons.Filled.Map, null, Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("Google xarita", style = MaterialTheme.typography.bodyMedium)
                }
            } else if (lat != null && lng != null) {
                OutlinedButton(onClick = { openUrl(context, "geo:$lat,$lng?q=$lat,$lng") }) {
                    Icon(Icons.Filled.Map, null, Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("Xarita", style = MaterialTheme.typography.bodyMedium)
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

private fun openUrl(context: Context, url: String) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(context, "Xarita ilovasi topilmadi", Toast.LENGTH_SHORT).show()
    }
}
