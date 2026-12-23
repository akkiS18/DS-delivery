package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.DishDto
import com.dsdelivery.admin.data.PatchSlideRequest
import com.dsdelivery.admin.data.SlideDto
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.PickOption
import com.dsdelivery.admin.ui.kit.SectionHeader

/** The ready colours of a slide; the keys are the server's (src/modules/promotions/scene.ts), the customers' app draws them. */
val SLIDE_TONES = listOf(
    "BROWN" to "Jigarrang", "AMBER" to "Sariq", "BLUE" to "Kök", "GREEN" to "Yaşil", "PURPLE" to "Binafşa", "LIME" to "Oç yaşil", "RED" to "Qizil",
)
const val SLIDE_HEADLINE_MAX = 18
const val SLIDE_SUBLINE_MAX = 24

/** What is still missing before the customers see the moving slide; null = it is complete. */
fun slideMissing(s: SlideDto): String? {
    val missing = listOfNotNull(
        "nomi".takeIf { s.headline.isNullOrBlank() }, "rangi".takeIf { s.tone.isNullOrBlank() }, "fonsiz rasmi".takeIf { s.cutoutVersion == null },
    )
    return if (missing.isEmpty()) null else missing.joinToString(", ")
}

/** Name, second line, colour and the dish of a slide. The price is never typed: customers see the dish's own price from the menu. */
@Composable
fun SlideLookDialog(slide: SlideDto, busy: Boolean, onDismiss: () -> Unit, onSave: (PatchSlideRequest) -> Unit) {
    val app = AdminApp.instance
    var headline by remember { mutableStateOf(slide.headline ?: slide.title.take(SLIDE_HEADLINE_MAX)) }
    var subline by remember { mutableStateOf(slide.subline.orEmpty()) }
    var tone by remember { mutableStateOf(slide.tone) }
    var productId by remember { mutableStateOf(slide.productId) }
    var dishes by remember { mutableStateOf<List<DishDto>?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(slide.id) {
        when (val r = app.repository.slideDishes(slide.id)) {
            is ApiResult.Ok -> dishes = r.data.dishes
            else -> failed = true
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Slayd yozuvi va rangi") },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                FormField(headline, { if (it.length <= SLIDE_HEADLINE_MAX) headline = it }, "Katta nomi", hint = "Masalan: Donar 3+1 (${headline.length}/$SLIDE_HEADLINE_MAX)")
                FormField(subline, { if (it.length <= SLIDE_SUBLINE_MAX) subline = it }, "Ikkinçi qator (şart emas)", hint = "Masalan: + 1 L kola (${subline.length}/$SLIDE_SUBLINE_MAX)")
                SectionHeader("Foni")
                SLIDE_TONES.forEach { (key, name) -> PickOption(name, selected = tone == key, onClick = { tone = key }) }
                SectionHeader("Qaysi taom sotiladi?")
                Text(
                    "Narxi menyudan olinadi. Taom sotuvda bölmasa, slayd özi yaşirinadi.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                PickOption("Taomsiz (narx körinmaydi)", selected = productId == null, onClick = { productId = null })
                val list = dishes
                if (list == null) {
                    // The dish chosen before stays chosen when the list cannot be read.
                    Text(
                        if (failed) "Taomlar röyxati yuklanmadi. Oynani yopib, qayta oçing." else "Taomlar yuklanmoqda…",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    list.forEach { d ->
                        PickOption("${d.name} · ${somText(d.priceSom.toLong())}" + if (d.isAvailable) "" else " (öçiq)", selected = productId == d.id, onClick = { productId = d.id })
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && headline.isNotBlank() && tone != null, onClick = {
                onSave(PatchSlideRequest(headline = headline.trim(), subline = subline.trim(), tone = tone, productId = productId.orEmpty()))
            }) { Text("Saqlaş") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}
