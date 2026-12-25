package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.KmTariffDto
import com.dsdelivery.admin.data.SurgeChoice
import com.dsdelivery.admin.data.SurgeDto
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.launch

private const val EXAMPLE_ROAD_M = 4_000

/** Yana > Kuryerlar > Narxlar: "Ortiqça yuklama" raises the price of the way for a while; the customer reads why right under the price. */
@Composable
internal fun SurgeCard(tariff: KmTariffDto, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    var surge by remember { mutableStateOf<SurgeDto?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<SurgeAsk?>(null) }
    LaunchedEffect(Unit) {
        when (val r = app.repository.surge()) {
            is ApiResult.Ok -> { surge = r.data.surge; loaded = true }
            is ApiResult.Unauthorized -> app.watcher.signOutLocally()
            else -> Unit
        }
    }
    val s = surge
    val base = kmFareSom(EXAMPLE_ROAD_M, tariff.insideSom, tariff.minSom)
    AdminCard(highlight = if (s != null) Tone.WARN else null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Ortiqça yuklama", style = MaterialTheme.typography.titleMedium)
                Text(
                    if (!loaded) "Holati hali yuklanmadi" else if (s == null) "Öçirilgan: mijoz odatdagi narxni köradi" else surgeUntilText(s),
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Switch(checked = s != null, enabled = loaded && (s != null || tariff.enabled), onCheckedChange = { on -> ask = if (on) SurgeAsk.EDIT else SurgeAsk.OFF })
        }
        if (!tariff.enabled) Text("Avval km böyiça narxni yoqing.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (s != null) {
            Text("+${s.percent}%", style = MaterialTheme.typography.displaySmall.merge(AmountStyle), color = WarnColor)
            Text("4 km: ${somText(base)} → ${somText(surgedSom(base, s.percent))}", style = MaterialTheme.typography.bodyMedium.merge(AmountStyle))
            Text("Mijozga: «${surgeCustomerText(s.reason)}»", style = MaterialTheme.typography.bodyMedium)
            SecondaryButton("Özgartiriş", { ask = SurgeAsk.EDIT })
        }
    }
    SurgeDialogs(ask, s, base, onClose = { ask = null }, onChanged = { surge = it }, onMessage = onMessage)
}

/** Diqqat: while the price is raised it must not be forgotten. */
@Composable
internal fun SurgeReminder(surge: SurgeDto, onChanged: () -> Unit, onMessage: (String) -> Unit) {
    var ask by remember { mutableStateOf<SurgeAsk?>(null) }
    AdminCard(highlight = Tone.WARN) {
        Text("Kuryer narxi +${surge.percent}% baland", style = MaterialTheme.typography.titleMedium)
        Text("${surgeUntilText(surge)}. Mijozga: «${surgeCustomerText(surge.reason)}»", style = MaterialTheme.typography.bodyMedium)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton("Hozir öçiriş", { ask = SurgeAsk.OFF }, Modifier.weight(1f))
            SecondaryButton("Özgartiriş", { ask = SurgeAsk.EDIT }, Modifier.weight(1f))
        }
    }
    SurgeDialogs(ask, surge, null, onClose = { ask = null }, onChanged = { onChanged() }, onMessage = onMessage)
}

private enum class SurgeAsk { EDIT, OFF }

@Composable
private fun SurgeDialogs(ask: SurgeAsk?, surge: SurgeDto?, exampleSom: Long?, onClose: () -> Unit, onChanged: (SurgeDto?) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun send(choice: SurgeChoice?, done: String) {
        if (saving) return
        saving = true
        error = null
        scope.launch {
            val res = unwrapCourier(app.repository.setSurge(choice)) { error = it }
            saving = false
            if (res != null) { onChanged(res.surge); onMessage(done); onClose() } else if (choice == null) { error?.let(onMessage); onClose() }
        }
    }

    if (ask == SurgeAsk.OFF) ConfirmDialog(
        title = "Narx odatdagiga qaytsinmi?", message = "Keyingi buyurtmalarda mijoz odatdagi narxni köradi. Oldin berilgan buyurtmalar narxi özgarmaydi.",
        confirmText = "Ha, öçiraman", busy = saving, onDismiss = onClose, onConfirm = { send(null, "Kuryer narxi odatdagiga qaytdi.") },
    )
    if (ask == SurgeAsk.EDIT) SurgeSheet(surge, exampleSom, saving, error, onDismiss = { error = null; onClose() }) { send(it, "Narx +${it.percent}% oşirildi.") }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun SurgeSheet(surge: SurgeDto?, exampleSom: Long?, saving: Boolean, error: String?, onDismiss: () -> Unit, onSave: (SurgeChoice) -> Unit) {
    var percent by remember { mutableIntStateOf(surge?.percent ?: 20) }
    var reason by remember { mutableStateOf(surge?.reason ?: "LOAD") }
    var term by remember { mutableStateOf(surge?.term ?: "3H") }
    ActionSheet(
        title = "Narxni oşiriş", subtitle = "Qöşimça pul töliq kuryerga boradi. Oldin berilgan buyurtmalar narxi özgarmaydi.",
        confirmText = "Ha, oşiraman", busy = saving, error = error, onDismiss = onDismiss, onConfirm = { onSave(SurgeChoice(percent, reason, term)) },
    ) {
        Text("Qançaga", style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SURGE_PERCENTS.forEach { p -> FilterChip(selected = percent == p, enabled = !saving, onClick = { percent = p }, label = { Text("+$p%") }) }
        }
        Text("Mijozga sababi", style = MaterialTheme.typography.titleSmall)
        SURGE_REASONS.forEach { (code, label) -> PickOption(label, reason == code, { reason = code }, enabled = !saving) }
        Text("Qaçongaça", style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SURGE_TERMS.forEach { (code, label) -> FilterChip(selected = term == code, enabled = !saving, onClick = { term = code }, label = { Text(label) }) }
        }
        Text("Mijoz şunday köradi", style = MaterialTheme.typography.titleSmall)
        AdminCard {
            Text("Kuryer olib keladi", style = MaterialTheme.typography.titleSmall)
            if (exampleSom != null) Text("${somText(surgedSom(exampleSom, percent))} · 4 km", style = MaterialTheme.typography.titleMedium.merge(AmountStyle))
            Notice(surgeCustomerText(reason), Tone.WARN)
        }
    }
}
