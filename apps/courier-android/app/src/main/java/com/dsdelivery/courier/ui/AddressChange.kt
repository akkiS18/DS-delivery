package com.dsdelivery.courier.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.data.AddressPriceDto
import com.dsdelivery.courier.data.DeliveryDto
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

const val ADDRESS_NOTE_MAX = 120

/** A place on the map under the pin. */
data class PickedPoint(val lat: Double, val lng: Double)

/** Only a price counted for the place that is under the pin right now may be confirmed. */
internal fun priceFor(point: PickedPoint?, counted: Pair<PickedPoint, AddressPriceDto>?): AddressPriceDto? =
    counted?.takeIf { point != null && it.first == point }?.second

/**
 * "Manzil o'zgardi" under the map: the courier moves the map, the server names the price, the courier tells it to the customer and confirms
 * only when the customer agrees. No price can be typed here.
 */
@Composable
internal fun AddressChangeSheet(d: DeliveryDto, point: PickedPoint?, maxHeight: Dp, onClose: () -> Unit, onChanged: () -> Unit) {
    val s = LocalStrings.current
    val engine = CourierApp.instance.engine
    val scope = rememberCoroutineScope()
    var counted by remember(d.id) { mutableStateOf<Pair<PickedPoint, AddressPriceDto>?>(null) }
    var error by remember(d.id) { mutableStateOf<String?>(null) }
    var note by remember(d.id) { mutableStateOf("") }
    var saving by remember(d.id) { mutableStateOf(false) }
    var retry by remember(d.id) { mutableIntStateOf(0) }

    LaunchedEffect(point, retry, d.arrivedAt) {
        if (point == null) return@LaunchedEffect
        delay(400) // the map is still being moved
        val (price, problem) = engine.previewAddress(d.id, point.lat, point.lng)
        counted = price?.let { point to it }
        error = problem
    }
    val price = priceFor(point, counted)

    PinnedSheet(
        maxHeight = maxHeight,
        body = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(s.addrTitle, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(s.addrHint, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (price != null) {
                Column(
                    Modifier.fillMaxWidth().background(DsCream, RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(s.addrNewPrice, style = MaterialTheme.typography.bodyMedium, color = DsInk)
                    Text(som(price.newSom, s.somSuffix), fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.ExtraBold, color = DsInk, maxLines = 1)
                    price.oldSom?.let { Text(s.addrOldPrice(som(it, s.somSuffix)), style = MaterialTheme.typography.bodyMedium, color = DsInk) }
                    if (price.arrived) Text(s.addrBothWays, style = MaterialTheme.typography.bodyMedium, color = DsInk)
                    if (price.collectSom != price.newSom) { // 0 = the card covers it: nothing to take
                        Text("${s.takeFromCustomer}: ${som(price.collectSom, s.somSuffix)}", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, color = DsInk)
                    }
                }
                Text(s.addrTellFirst, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            } else if (error == null) {
                Text(s.addrCounting, style = MaterialTheme.typography.bodyLarge)
            }
            error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.error) }
            OutlinedTextField(
                value = note,
                onValueChange = { note = it.take(ADDRESS_NOTE_MAX) },
                label = { Text(s.addrNote) },
                singleLine = true,
                enabled = !saving,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(),
            )
        },
        footer = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onClose, enabled = !saving, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(58.dp)) {
                    Text(s.cancelBack, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, maxLines = 1)
                }
                Button(
                    onClick = {
                        val at = point
                        if (at != null && price != null && !saving) {
                            saving = true
                            scope.launch {
                                val problem = engine.changeAddress(d.id, at.lat, at.lng, price.newSom, note)
                                saving = false
                                if (problem == null) onChanged()
                                else {
                                    // The price may have moved: count again, so the courier never confirms an old one.
                                    counted = null
                                    retry++
                                    error = problem
                                }
                            }
                        }
                    },
                    enabled = price != null && !saving,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.weight(1.3f).height(58.dp),
                ) {
                    if (saving) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    else Text(s.addrConfirm, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold, maxLines = 1)
                }
            }
        },
    )
}
