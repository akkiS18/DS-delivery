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
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.data.OfferDto
import kotlinx.coroutines.delay

/** Mockup-faithful bottom sheet body for the 40-second incoming offer over the live map. */
@Composable
fun OfferSheetContent(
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

    val isCash = offer.payment.method == "CASH"
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                "${s.newOfferTitle} #${offer.orderCode}",
                fontSize = 16.sp,
                fontWeight = FontWeight.ExtraBold,
                color = Color(0xFF0F172A),
            )
            Surface(
                shape = RoundedCornerShape(50),
                color = if (isCash) Color(0xFFFEF3C7) else Color(0xFFE7F6EE),
            ) {
                Text(
                    if (isCash) s.payMethodCash else s.payMethodCard,
                    color = if (isCash) Color(0xFFB45309) else Color(0xFF087F5B),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
            Spacer(Modifier.weight(1f))
            Box(Modifier.background(UrgentColor, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp)) {
                Text(mmss(leftSec), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }

        if (ringing) {
            OutlinedButton(onClick = onSilence, shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth().height(40.dp)) {
                Text(s.silenceAlarm, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        Surface(shape = RoundedCornerShape(14.dp), color = Color(0xFFE7F6EE), modifier = Modifier.fillMaxWidth()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    Text(s.yourEarning, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF064E3B).copy(alpha = 0.8f))
                    Text(som(offer.courierSom, s.somSuffix), fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Color(0xFF064E3B))
                }
                if (offer.dsShareSom > 0) {
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            s.feeBreakdown(som(offer.deliveryFeeSom, s.somSuffix), som(offer.dsShareSom, s.somSuffix)),
                            fontSize = 11.sp,
                            color = Color(0xFF064E3B).copy(alpha = 0.85f),
                        )
                    }
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(8.dp).background(Color(0xFFD97706), CircleShape))
                Text(
                    offer.restaurant.name + (offer.distanceM?.let { " (~$it m)" } ?: ""),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Color(0xFF0F172A),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(8.dp).background(Color(0xFFDC2626), CircleShape))
                Text(
                    offer.delivery.address,
                    fontSize = 13.sp,
                    color = Color(0xFF334155),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            offer.delivery.roadM?.let {
                Text(s.roadDistance(routeDistance(it, s)), fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A), modifier = Modifier.padding(start = 16.dp))
            }
        }

        if (isCash) {
            val warnText = if (offer.payment.payToRestaurantSom > 0) {
                s.cashOfferPayAndCollect(
                    som(offer.payment.payToRestaurantSom, s.somSuffix),
                    som(offer.payment.collectFromCustomerSom, s.somSuffix),
                )
            } else {
                s.cashOfferCollectFeeOnly(som(offer.payment.collectFromCustomerSom, s.somSuffix))
            }
            Box(Modifier.fillMaxWidth().background(WarnColor.copy(alpha = 0.12f), RoundedCornerShape(10.dp)).padding(10.dp)) {
                Text(warnText, color = WarnColor, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(
                onClick = onDecline,
                enabled = !busy,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = UrgentColor),
                border = BorderStroke(1.4.dp, UrgentColor),
                modifier = Modifier.weight(1f).height(50.dp),
            ) {
                Text(s.declineBtn, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            }
            Button(
                onClick = onAccept,
                enabled = !busy,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF087F5B), contentColor = Color.White),
                modifier = Modifier.weight(2f).height(50.dp),
            ) {
                if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                else Text(s.acceptBtn, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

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
                offer.delivery.roadM?.let {
                    Text(s.roadDistance(routeDistance(it, s)), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                }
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
