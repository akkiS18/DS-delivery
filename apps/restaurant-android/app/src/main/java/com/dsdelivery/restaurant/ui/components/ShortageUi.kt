package com.dsdelivery.restaurant.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.dsdelivery.restaurant.data.model.Order
import com.dsdelivery.restaurant.data.model.ServerClock
import com.dsdelivery.restaurant.data.model.Shortage
import com.dsdelivery.restaurant.data.model.ShortageAnswer
import com.dsdelivery.restaurant.data.model.ShortageState
import com.dsdelivery.restaurant.data.model.answerText
import com.dsdelivery.restaurant.data.model.answerTitle
import com.dsdelivery.restaurant.data.model.som
import com.dsdelivery.restaurant.ui.theme.BrandMintLight
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.ErrorBg
import com.dsdelivery.restaurant.ui.theme.ErrorText
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.WarningText

@Composable
fun ShortageButton(onClick: () -> Unit, enabled: Boolean, modifier: Modifier = Modifier) {
    OutlinedButton(
        onClick = onClick, enabled = enabled, shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp, WarningText),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = WarningText), modifier = modifier.fillMaxWidth().heightIn(min = 48.dp)
    ) { Text("Bitta taom tugagan", fontWeight = FontWeight.Bold) }
}

/** "Qaysi taom tugadi?": the dishes of the order, and what happens to them in the menu. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShortageSheet(order: Order, onAsk: (itemIds: List<String>, menu: String) -> Unit, onDismiss: () -> Unit) {
    val dishes = order.items.filter { it.id != null && !it.packaging }
    var picked by remember(order.id) { mutableStateOf(emptySet<String>()) }
    var offInMenu by remember(order.id) { mutableStateOf(true) }
    var today by remember(order.id) { mutableStateOf(true) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Color.White) {
        Column(
            modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Column {
                Text("Qaysi taom tugadi?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text("${order.orderNumberDisplay} • mijozdan nima qilishni so‘raymiz", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            dishes.forEach { item ->
                val id = item.id.orEmpty()
                val on = id in picked
                Surface(
                    shape = RoundedCornerShape(12.dp), color = if (on) WarningBg else Color.White, border = BorderStroke(if (on) 2.dp else 1.dp, if (on) WarningText else MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().toggleable(value = on, role = Role.Checkbox) { picked = if (it) picked + id else picked - id }
                ) {
                    Row(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp).heightIn(min = 36.dp), verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = on, onCheckedChange = null)
                        Text("${item.quantity} × ${item.name}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).padding(horizontal = 12.dp))
                        Text(item.formattedSubtotal, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            Row(modifier = Modifier.fillMaxWidth().toggleable(value = offInMenu, role = Role.Switch) { offInMenu = it }.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Menyuda ham o‘chirilsin", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Switch(checked = offInMenu, onCheckedChange = null)
            }
            if (offInMenu) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    ChoiceBox("Bugunga", today, Modifier.weight(1f)) { today = true }
                    ChoiceBox("Men yoqmaguncha", !today, Modifier.weight(1f)) { today = false }
                }
            }
            Text(
                "Mijoz qolganini oladi, boshqa taom tanlaydi yoki bekor qiladi. Javob kelguncha tayyorlashni boshlamang. 10 daqiqada javob bo‘lmasa, unga DS qo‘ng‘iroq qiladi.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onDismiss, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f).heightIn(min = 52.dp)) { Text("Yopish") }
                Button(
                    onClick = { onAsk(picked.toList(), if (!offInMenu) "NONE" else if (today) "TODAY" else "UNTIL_ON") }, enabled = picked.isNotEmpty(), shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.weight(1.4f).heightIn(min = 52.dp)
                ) { Text("Mijozdan so‘rash", fontWeight = FontWeight.Bold) }
            }
        }
    }
}

/** On the order: the open question with the time left, or the customer's answer. */
@Composable
fun ShortagePanel(s: Shortage, clock: ServerClock?, nowElapsed: State<Long>, onWithdraw: (() -> Unit)?, busy: Boolean, modifier: Modifier = Modifier, onSeen: (() -> Unit)? = null) {
    val (bg, fg) = when (s.state) {
        ShortageState.CANCELLED -> ErrorBg to ErrorText
        ShortageState.KEPT -> BrandMintLight to BrandPrimaryDark
        else -> WarningBg to WarningText
    }
    Surface(color = bg, shape = RoundedCornerShape(12.dp), modifier = modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(if (s.open) "Mijozdan so‘raldi" else s.answerTitle(), color = fg, fontWeight = FontWeight.Bold)
            Text("Tugagan: ${s.missingNames}", color = fg, style = MaterialTheme.typography.bodyMedium)
            if (s.state == ShortageState.ASKED) {
                val left = s.minutesLeft(clock, nowElapsed.value)
                Text(
                    (if (left == null || left > 0) "Javob kutilmoqda" + (left?.let { ": $it daqiqa qoldi" } ?: "") + "." else "Mijoz javob bermadi, unga DS qo‘ng‘iroq qilyapti.") + " Tayyorlashni hali boshlamang.",
                    color = fg, style = MaterialTheme.typography.bodyMedium
                )
                if (onWithdraw != null) TextButton(onClick = onWithdraw, enabled = !busy) { Text("Taom bor ekan", color = fg, fontWeight = FontWeight.Bold) }
            } else {
                if (s.state == ShortageState.KEPT && s.newTotalSom != null && s.newTotalSom != s.oldTotalSom) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(som(s.oldTotalSom), color = fg, textDecoration = TextDecoration.LineThrough)
                        Text(som(s.newTotalSom), color = fg, fontWeight = FontWeight.Bold)
                    }
                }
                Text(s.answerText() + if (s.state == ShortageState.PAYING) " Tayyorlashni hali boshlamang." else "", color = fg, style = MaterialTheme.typography.bodyMedium)
                if (onSeen != null) Button(onClick = onSeen, enabled = !busy, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), shape = RoundedCornerShape(10.dp)) { Text("Tushundim", fontWeight = FontWeight.Bold) }
            }
        }
    }
}

/** At the top of the orders list until somebody confirms it: the order itself may be in another tab, or closed. */
@Composable
fun ShortageAnswerStrip(a: ShortageAnswer, onOpen: () -> Unit, onSeen: () -> Unit) {
    val cancelled = a.shortage.state == ShortageState.CANCELLED
    val fg = if (cancelled) ErrorText else BrandPrimaryDark
    Surface(onClick = onOpen, color = if (cancelled) ErrorBg else BrandMintLight, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
        Row(modifier = Modifier.padding(start = 14.dp, end = 6.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text("#${a.orderCode}: ${a.shortage.answerTitle()}", color = fg, fontWeight = FontWeight.Bold)
                Text(a.shortage.answerText(), color = fg, style = MaterialTheme.typography.bodySmall)
            }
            TextButton(onClick = onSeen) { Text("Tushundim", color = fg, fontWeight = FontWeight.Bold) }
        }
    }
}
