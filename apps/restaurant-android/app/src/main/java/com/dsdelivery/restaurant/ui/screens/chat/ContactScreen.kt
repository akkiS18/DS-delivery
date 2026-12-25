package com.dsdelivery.restaurant.ui.screens.chat

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.LocalTaxi
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.RestaurantMenu
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.ErrorText

@Composable
internal fun CallDialog(initial: String, busy: Boolean, error: String?, onSend: (String) -> Unit, onDismiss: () -> Unit) {
    var phone by rememberSaveable { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Sizga qo‘ng‘iroq qilaylikmi?", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Operator shu raqamga qo‘ng‘iroq qiladi. So‘rovingiz suhbatda ko‘rinib turadi.")
                OutlinedTextField(value = phone, onValueChange = { phone = it.take(20) }, label = { Text("Telefon raqam") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = ErrorText) }
            }
        },
        confirmButton = { Button(onClick = { onSend(phone.trim()) }, enabled = !busy && phone.count(Char::isDigit) in 9..15, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("So‘rov yuborish") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Yopish") } }
    )
}

private fun iconOf(t: ChatTopic): ImageVector = when (t) {
    ChatTopic.TAXI_LATE -> Icons.Default.LocalTaxi
    ChatTopic.DISH_OUT -> Icons.Default.RestaurantMenu
    ChatTopic.CUSTOMER_NO_ANSWER -> Icons.Default.Phone
    ChatTopic.PAYMENT -> Icons.Default.CreditCard
    ChatTopic.OTHER -> Icons.AutoMirrored.Filled.Chat
}

/** "#B6X2Q: nima bo‘ldi?" - the reasons to write to DS about an order. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrderHelpSheet(orderNumber: String, topics: List<ChatTopic>, supportPhone: String?, onTopic: (ChatTopic) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Color.White) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 24.dp).navigationBarsPadding()) {
            Text("$orderNumber: nima bo‘ldi?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text("Buyurtma ma’lumoti xabarga o‘zi qo‘shiladi, raqamini yozish shart emas.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 6.dp))
            topics.forEachIndexed { i, t ->
                if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
                Row(modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp).clickable { onTopic(t) }, verticalAlignment = Alignment.CenterVertically) {
                    Icon(iconOf(t), contentDescription = null, tint = BrandPrimary)
                    Spacer(Modifier.width(14.dp))
                    Text(t.label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 12.dp)) {
                OutlinedButton(onClick = onDismiss, shape = RoundedCornerShape(24.dp), modifier = Modifier.weight(1f).heightIn(min = 52.dp)) { Text("Yopish") }
                supportPhone?.let { p ->
                    Button(onClick = { context.dial(p) }, shape = RoundedCornerShape(24.dp), colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.weight(1.3f).heightIn(min = 52.dp)) { Text("Qo‘ng‘iroq qilish") }
                }
            }
        }
    }
}
