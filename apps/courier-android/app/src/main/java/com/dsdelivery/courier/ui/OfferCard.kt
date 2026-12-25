package com.dsdelivery.courier.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.data.OfferDto

/** The 40-second offer: what the courier keeps comes first, then the two places and the cash. The timer stands over the map (see MainScreen). */
@Composable
fun OfferSheetContent(
    offer: OfferDto,
    maxHeight: Dp?,
    ringing: Boolean,
    busy: Boolean,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
    onSilence: () -> Unit,
) {
    val s = LocalStrings.current
    PinnedSheet(
        maxHeight = maxHeight,
        body = {
            Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f)) {
                    Text(s.youKeep, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(som(offer.courierSom, s.somSuffix), fontSize = 34.sp, lineHeight = 40.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary, maxLines = 1, softWrap = false)
                }
                Column(horizontalAlignment = Alignment.End) {
                    offer.delivery.roadM?.let { Text(routeDistance(it, s), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold, maxLines = 1) }
                    Text("#${offer.orderCode}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                }
            }
            if (offer.dsShareSom > 0) {
                Text(
                    s.feeBreakdown(som(offer.deliveryFeeSom, s.somSuffix), som(offer.dsShareSom, s.somSuffix)),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            StopRow(
                customer = false, title = offer.restaurant.name,
                note = listOfNotNull(offer.distanceM?.let { s.distApprox(routeDistance(it, s)) }, offer.restaurant.address).joinToString("\n"),
            )
            StopRow(customer = true, title = offer.delivery.address, note = null)
            MoneyBox(tripMoney(offer.payment), atDoor = false, s = s)
        },
        footer = {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = onDecline, enabled = !busy, shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    border = BorderStroke(2.dp, MaterialTheme.colorScheme.error),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 6.dp),
                    modifier = Modifier.weight(1f).height(58.dp),
                ) { Text(s.declineBtn, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, maxLines = 1) }
                Button(
                    onClick = onAccept, enabled = !busy, shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1.7f).height(58.dp),
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    else Text(s.acceptBtn, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, maxLines = 1)
                }
            }
            if (ringing) TextButton(onClick = onSilence, modifier = Modifier.fillMaxWidth().height(48.dp)) { Text(s.silenceAlarm, style = MaterialTheme.typography.labelLarge) }
        },
    )
}

/** The same offer as a card, for the list shown when the map cannot open. */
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
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(s.newOfferTitle, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                OfferTimer(offer.expiresAt, clockOffsetMs)
            }
            OfferSheetContent(offer, null, ringing, busy, onAccept, onDecline, onSilence)
        }
    }
}
