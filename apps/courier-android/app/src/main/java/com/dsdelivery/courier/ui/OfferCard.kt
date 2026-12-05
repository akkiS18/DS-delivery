package com.dsdelivery.courier.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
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
import androidx.compose.material3.Surface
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

/** Timed 40-second incoming offer card with loud alarm silence, Accept and Decline. */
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
    val s = LocalStrings.current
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
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(2.5.dp, UrgentColor),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${s.newOfferTitle} #${offer.orderCode}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                Box(Modifier.background(UrgentColor, RoundedCornerShape(50)).padding(horizontal = 12.dp, vertical = 5.dp)) {
                    Text(mmss(leftSec), color = Color.White, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
            }

            if (ringing) {
                OutlinedButton(onClick = onSilence, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(s.silenceAlarm)
                }
            }

            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.primaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        "${s.yourEarning}: ${som(offer.courierSom, s.somSuffix)}",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        fontWeight = FontWeight.Bold,
                    )
                    if (offer.dsShareSom > 0) {
                        Text(
                            s.feeBreakdown(som(offer.deliveryFeeSom, s.somSuffix), som(offer.dsShareSom, s.somSuffix)),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.85f),
                        )
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(s.pickupLabel, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                Text(offer.restaurant.name, style = MaterialTheme.typography.titleMedium)
                Text(offer.restaurant.address ?: s.addressMissing, style = MaterialTheme.typography.bodyLarge)
                offer.distanceM?.let {
                    Text(s.distApprox(it), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(s.dropoffLabel, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                Text(offer.delivery.address, style = MaterialTheme.typography.bodyLarge)
            }

            if (offer.payment.method == "CASH") {
                val warnText = if (offer.payment.payToRestaurantSom > 0) {
                    s.cashOfferPayAndCollect(
                        som(offer.payment.payToRestaurantSom, s.somSuffix),
                        som(offer.payment.collectFromCustomerSom, s.somSuffix),
                    )
                } else {
                    s.cashOfferCollectFeeOnly(som(offer.payment.collectFromCustomerSom, s.somSuffix))
                }
                Box(Modifier.fillMaxWidth().background(WarnColor.copy(alpha = 0.14f), RoundedCornerShape(12.dp)).padding(12.dp)) {
                    Text(
                        warnText,
                        color = WarnColor,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            } else {
                Text(
                    s.cardPaidNote,
                    color = OkColor,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = onDecline,
                    enabled = !busy,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor),
                    border = BorderStroke(1.5.dp, UrgentColor),
                    modifier = Modifier.weight(1f).height(56.dp),
                ) {
                    Text(s.declineBtn, style = MaterialTheme.typography.labelLarge)
                }
                Button(
                    onClick = onAccept,
                    enabled = !busy,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary),
                    modifier = Modifier.weight(2f).height(56.dp),
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
                    else Text(s.acceptBtn, style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}
