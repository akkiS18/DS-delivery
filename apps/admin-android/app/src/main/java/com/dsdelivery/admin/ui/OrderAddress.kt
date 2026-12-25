package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.EditLocationAlt
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.AddressPriceDto
import com.dsdelivery.admin.data.NewAddressRequest
import com.dsdelivery.admin.data.PlaceRequest
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.launch

private const val NOTE_MAX = 120

/** What the administrator reads before changing the address. Pure, so it is unit-tested. */
fun addressPriceLines(p: AddressPriceDto): List<String> = listOfNotNull(
    p.oldSom?.let { "Avvalgi yöl haqi: ${somText(it)}" },
    if (p.arrived) "Eski manzilga borgani ham, u yerdan yangi manzilgaça yöl ham hisoblandi." else "Restorandan yangi manzilgaça hisoblandi.",
    p.onCardSom?.let { "Kartada tölangan: ${somText(it)}" },
    when {
        p.onCardSom != null && p.collectSom == 0L -> "Eşik oldida pul olinmaydi."
        p.onCardSom != null -> "Eşik oldida olinadi: ${somText(p.collectSom)}"
        p.collectSom != p.newSom -> "Mijoz jami beradi: ${somText(p.collectSom)}"
        else -> null
    },
    p.onCardSom?.takeIf { it > p.newSom }?.let { "Ortiqça tölangan: ${somText(it - p.newSom)}. Mijozga qaytariş kerak bölişi mumkin." },
)

/** The JSON of the point editor page: the pin stands on the current address, the restaurant is shown for orientation. */
internal fun addressEditorPayload(o: TodayOrderDto): String = SHARED_GSON.toJson(
    linkedMapOf(
        "mode" to "point", "pointFor" to "customer", "zones" to emptyList<Any>(),
        "restaurants" to listOf(linkedMapOf("id" to "customer", "name" to "Mijoz", "lat" to o.delivery.lat, "lng" to o.delivery.lng)),
        "pointRestaurantId" to "customer",
    ),
)

/** "Manzil özgardi" (owner decision 2026-12-23): mark the new place, the server names the price, the customer agrees by phone, confirm. */
@Composable
fun ChangeAddress(o: TodayOrderDto, onChanged: () -> Unit) {
    var choosing by remember { mutableStateOf(false) }
    var place by remember { mutableStateOf<PlaceRequest?>(null) }
    SecondaryButton("Manzil özgardi", onClick = { choosing = true }, icon = Icons.Filled.EditLocationAlt)
    if (choosing) {
        Dialog(onDismissRequest = { choosing = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                ZoneEditorScreen("Yangi manzil: #${o.code}", remember(o.code) { addressEditorPayload(o) }, busy = false, onBack = { choosing = false }) { r ->
                    if (r.lat != null && r.lng != null) {
                        place = PlaceRequest(r.lat, r.lng)
                        choosing = false
                    }
                }
            }
        }
    }
    place?.let { AddressSheet(o, it, onClose = { place = null }, onChanged = onChanged) }
}

@Composable
private fun AddressSheet(o: TodayOrderDto, at: PlaceRequest, onClose: () -> Unit, onChanged: () -> Unit) {
    val repository = AdminApp.instance.repository
    val scope = rememberCoroutineScope()
    var arrived by remember { mutableStateOf<Boolean?>(null) }
    var price by remember { mutableStateOf<AddressPriceDto?>(null) }
    var note by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }

    LaunchedEffect(arrived, retry) {
        val reached = arrived ?: return@LaunchedEffect
        price = null
        price = unwrap(repository.previewAddress(o.code, at.copy(arrived = reached))) { error = it }
    }

    val p = price
    ActionSheet(
        title = "Yangi manzil: #${o.code}",
        subtitle = "Narxni tizim hisoblaydi. Avval mijozga ayting, rozi bölsa tasdiqlang.",
        confirmText = "Mijoz rozi",
        enabled = p != null && !busy, busy = busy, error = error,
        onDismiss = onClose,
        amount = p?.let { { AmountLine(it) } },
        onConfirm = {
            val reached = arrived
            if (p != null && reached != null) {
                busy = true; error = null
                scope.launch {
                    val done = unwrap(repository.changeAddress(o.code, NewAddressRequest(at.lat, at.lng, reached, p.newSom, note.trim().ifEmpty { null }))) { error = it }
                    busy = false
                    onChanged()
                    if (done != null) onClose() else retry++ // the price may have moved: count again
                }
            }
        },
    ) {
        Text("Haydovçi eski manzilga yetib borganmi?", style = MaterialTheme.typography.labelLarge)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PickOption("Yöq, hali bormagan", arrived == false, { arrived = false; error = null }, enabled = !busy)
            PickOption("Ha, borib bölgan", arrived == true, { arrived = true; error = null }, enabled = !busy)
        }
        FormField(note, { note = it.take(NOTE_MAX) }, label = "Möljal (ixtiyoriy)", hint = "Masalan: 22-maktab yonida", enabled = !busy)
        if (o.delivery.mode == "TAXI") Notice("Taksi operatoriga qönğiroq qilib, yangi manzil va narxni ayting. Ilovasida ham yangilanadi.", Tone.WARN)
        else Notice("Kuryer ilovasida manzil va narx özi yangilanadi.", Tone.INFO)
    }
}

@Composable
private fun AmountLine(p: AddressPriceDto) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(somText(p.newSom), style = MaterialTheme.typography.displaySmall.merge(AmountStyle))
        addressPriceLines(p).forEach { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}
