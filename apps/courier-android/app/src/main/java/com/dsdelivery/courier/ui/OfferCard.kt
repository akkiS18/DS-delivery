package com.dsdelivery.courier.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.data.OfferDto
import kotlinx.coroutines.delay

/** Timed 40-second incoming offer card with loud alarm silence, Accept ("Olaman") and Decline ("Yöq"). */
@Composable
fun OfferCard(
    offer: OfferDto,
    clockOffsetMs: Long,
    ringing: Boolean,
    busy: Boolean,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
    onSilence: () -> Unit,
) {
    val endMs = remember(offer.expiresAt) {
        runCatching { java.time.Instant.parse(offer.expiresAt).toEpochMilli() }.getOrDefault(0L)
    }
    var leftSec by remember(endMs, clockOffsetMs) { mutableStateOf(((endMs - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0)) }
    LaunchedEffect(endMs, clockOffsetMs) {
        while (true) {
            leftSec = ((endMs - (System.currentTimeMillis() + clockOffsetMs)) / 1000).coerceAtLeast(0)
            delay(1000)
        }
    }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(3.dp, UrgentColor),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Yangi taklif #${offer.orderCode}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                Box(Modifier.background(UrgentColor, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 5.dp)) {
                    Text(mmss(leftSec), color = Color.White, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
            }

            if (ringing) {
                OutlinedButton(onClick = onSilence, modifier = Modifier.fillMaxWidth()) {
                    Text("🔕 Ovozni öçiriş")
                }
            }

            Text(
                "Daromadingiz: ${som(offer.courierSom)}" + if (offer.dsShareSom > 0) " (yetkaziş ${som(offer.deliveryFeeSom)} − DS ${som(offer.dsShareSom)})" else "",
                style = MaterialTheme.typography.titleMedium,
                color = OkColor,
            )

            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Olib ketiş", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                Text(offer.restaurant.name, style = MaterialTheme.typography.titleMedium)
                Text(offer.restaurant.address ?: "Manzil kiritilmagan", style = MaterialTheme.typography.bodyLarge)
                offer.distanceM?.let {
                    Text("Sizdan masofa: ~$it m", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Yetkaziş", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                Text(offer.delivery.address, style = MaterialTheme.typography.bodyLarge)
            }

            if (offer.payment.method == "CASH") {
                Box(Modifier.fillMaxWidth().background(WarnColor.copy(alpha = 0.14f), RoundedCornerShape(10.dp)).padding(10.dp)) {
                    Text(
                        "NAQD buyurtma: mijozdan ${som(offer.payment.collectFromCustomerSom)} olasiz va adminga topşirasiz.",
                        color = WarnColor,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            } else {
                Text(
                    "Karta orqali tölangan — mijozdan pul olinmaydi.",
                    color = OkColor,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = onDecline,
                    enabled = !busy,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor),
                    border = BorderStroke(1.5.dp, UrgentColor),
                    modifier = Modifier.weight(1f).height(56.dp),
                ) {
                    Text("Yöq")
                }
                Button(
                    onClick = onAccept,
                    enabled = !busy,
                    colors = ButtonDefaults.buttonColors(containerColor = OkColor, contentColor = Color.White),
                    modifier = Modifier.weight(2f).height(56.dp),
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                    else Text("Olaman")
                }
            }
        }
    }
}
