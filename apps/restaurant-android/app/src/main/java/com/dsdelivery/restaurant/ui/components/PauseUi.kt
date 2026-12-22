package com.dsdelivery.restaurant.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.dsdelivery.restaurant.data.model.PauseChoice
import com.dsdelivery.restaurant.data.model.TimedPause
import com.dsdelivery.restaurant.data.model.formatClock
import com.dsdelivery.restaurant.data.model.pauseLeftText
import com.dsdelivery.restaurant.ui.theme.BrandMintLight
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.TextMuted
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import com.dsdelivery.restaurant.ui.theme.WarningText

/** "Qabulni qancha vaqtga to‘xtatamiz?" (mockup 13.1). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PauseSheet(onPause: (PauseChoice) -> Unit, onDismiss: () -> Unit) {
    var choice by rememberSaveable { mutableStateOf(PauseChoice.HOUR) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Color.White) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 24.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Qabulni qancha vaqtga to‘xtatamiz?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text("Hozirgi buyurtmalar davom etadi, faqat yangisi kelmaydi.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            PauseChoice.entries.chunked(2).forEach { pair ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    pair.forEach { ChoiceBox(it.label, it == choice, Modifier.weight(1f)) { choice = it } }
                }
            }
            InfoLine(
                when (choice) {
                    PauseChoice.HALF_HOUR -> "Soat ${formatClock(System.currentTimeMillis() + 30 * 60_000L)} da qabul o‘zi ochiladi"
                    PauseChoice.HOUR -> "Soat ${formatClock(System.currentTimeMillis() + 60 * 60_000L)} da qabul o‘zi ochiladi"
                    PauseChoice.NEXT_DAY -> "Keyingi ish kuni ochilish vaqtida qabul o‘zi ochiladi"
                    PauseChoice.ENDLESS -> "Qabulni o‘zingiz yoqasiz"
                }
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onDismiss, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f).heightIn(min = 52.dp)) { Text("Yopish") }
                Button(
                    onClick = { onPause(choice) }, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f).heightIn(min = 52.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFB45309), contentColor = Color.White)
                ) { Text("To‘xtatish", fontWeight = FontWeight.Bold) }
            }
        }
    }
}

/** One answer of a short list, big enough for a kitchen finger. */
@Composable
fun ChoiceBox(label: String, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = if (selected) BrandMintLight else Color.White,
        border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) BrandPrimary else TextMuted),
        modifier = modifier.selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
    ) {
        Text(
            label, textAlign = TextAlign.Center, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyLarge,
            color = if (selected) BrandPrimaryDark else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 14.dp)
        )
    }
}

/** A quiet explanation with a clock, on mint. */
@Composable
fun InfoLine(text: String, modifier: Modifier = Modifier) {
    Surface(color = BrandMintLight, shape = RoundedCornerShape(12.dp), modifier = modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Default.Schedule, contentDescription = null, tint = BrandPrimaryDark, modifier = Modifier.size(20.dp))
            Text(text, color = BrandPrimaryDark, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        }
    }
}

/** The running pause at the top of the orders list (mockup 13.2). */
@Composable
fun TimedPauseCard(pause: TimedPause, busy: Boolean, onExtend: () -> Unit, onResume: () -> Unit, modifier: Modifier = Modifier) {
    val now = rememberNowElapsed(periodMs = 5_000L)
    Surface(color = WarningBg, shape = RoundedCornerShape(14.dp), modifier = modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Column {
                Text("Tanaffus: ${pauseLeftText(pause.leftMs(now.value))} qoldi", color = WarningText, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                Text("${pause.untilText} da qabul o‘zi ochiladi", color = WarningText, style = MaterialTheme.typography.bodyMedium)
            }
            LinearProgressIndicator(progress = { pause.leftFraction(now.value) }, color = WarningOrange, trackColor = Color(0xFFF3D98B), modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(
                    onClick = onExtend, enabled = !busy, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, WarningText),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = WarningText), modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                ) { Text("Yana 30 daqiqa", fontWeight = FontWeight.Bold) }
                Button(onClick = onResume, enabled = !busy, shape = RoundedCornerShape(10.dp), colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                    Text("Hozir ochish", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}
