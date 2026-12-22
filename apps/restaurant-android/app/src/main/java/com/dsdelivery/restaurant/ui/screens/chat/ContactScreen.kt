package com.dsdelivery.restaurant.ui.screens.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.HeadsetMic
import androidx.compose.material.icons.filled.LocalTaxi
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PhoneCallback
import androidx.compose.material.icons.filled.RestaurantMenu
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.dsdelivery.restaurant.data.api.dto.ChatRowDto
import com.dsdelivery.restaurant.data.chat.ChatCenter
import com.dsdelivery.restaurant.ui.theme.BrandMintLight
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.ErrorText
import kotlinx.coroutines.delay

/** "Aloqa": write to DS, call it, ask to be called, and every conversation of the restaurant. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ContactScreen(viewModel: ContactViewModel, center: ChatCenter, onBack: () -> Unit, onOpenChat: (chatId: String?) -> Unit) {
    val chats by center.chats.collectAsState()
    val phone by center.supportPhone.collectAsState()
    val state by viewModel.state.collectAsState()
    val context = LocalContext.current
    var askCall by rememberSaveable { mutableStateOf(false) }
    val general = chats.firstOrNull { !it.feedback && it.orderId == null }

    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) { owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { while (true) { center.refresh(); delay(15_000) } } }

    if (askCall) CallDialog(
        initial = remember { center.myPhone }, busy = state.busy, error = state.error,
        onSend = { viewModel.requestCall(it) { askCall = false; onOpenChat(center.chats.value.firstOrNull { c -> !c.feedback && c.orderId == null }?.id) } },
        onDismiss = { askCall = false; viewModel.clearError() }
    )

    Scaffold(topBar = {
        TopAppBar(
            title = { Text("Aloqa", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) },
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Orqaga") } },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = BrandPrimary, titleContentColor = Color.White, navigationIconContentColor = Color.White)
        )
    }) { inner ->
        Column(modifier = Modifier.fillMaxSize().padding(inner).background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            WhiteCard {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 12.dp)) {
                    RoundIcon(Icons.Default.HeadsetMic)
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text("DS yordam", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("Buyurtma, to‘lov yoki ilova bo‘yicha savol bo‘lsa", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(bottom = 12.dp)) {
                    Button(onClick = { onOpenChat(general?.id) }, shape = RoundedCornerShape(10.dp), colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.weight(1f).heightIn(min = 52.dp)) {
                        Icon(Icons.AutoMirrored.Filled.Chat, contentDescription = null, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text("Yozish")
                    }
                    phone?.let { p ->
                        OutlinedButton(onClick = { context.dial(p) }, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f).heightIn(min = 52.dp)) {
                            Icon(Icons.Default.Phone, contentDescription = null, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text("Qo‘ng‘iroq")
                        }
                    }
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
                Row(modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable { askCall = true }, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.PhoneCallback, contentDescription = null, tint = BrandPrimary)
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Menga qo‘ng‘iroq qiling", style = MaterialTheme.typography.bodyLarge)
                        Text("Raqamni qoldirasiz, operator o‘zi teradi", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (chats.isNotEmpty()) {
                Text("Suhbatlar", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                WhiteCard { chats.forEachIndexed { i, c -> if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant); ChatRow(c) { onOpenChat(c.id) } } }
            }
            Text("Suhbatlar shu restoranning hamma telefonida ko‘rinadi. Xabar kelganda qisqa ovoz chiqadi, buyurtma qo‘ng‘irog‘i chalmaydi.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun WhiteCard(content: @Composable () -> Unit) {
    Card(shape = RoundedCornerShape(14.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), elevation = CardDefaults.cardElevation(1.dp), modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(horizontal = 16.dp)) { content() }
    }
}

@Composable
private fun RoundIcon(icon: ImageVector) = Icon(icon, contentDescription = null, tint = BrandPrimary, modifier = Modifier.background(BrandMintLight, CircleShape).padding(9.dp).size(22.dp))

@Composable
private fun ChatRow(c: ChatRowDto, onClick: () -> Unit) {
    Row(modifier = Modifier.fillMaxWidth().heightIn(min = 68.dp).clickable(onClick = onClick).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        RoundIcon(if (c.feedback) Icons.Default.StarBorder else Icons.AutoMirrored.Filled.Chat)
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(c.title, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text((if (c.lastFrom == "RESTAURANT") "Siz: " else "") + c.lastText.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(whenText(c.lastAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (c.unread > 0) Badge { Text(c.unread.toString()) }
        }
    }
}

@Composable
private fun CallDialog(initial: String, busy: Boolean, error: String?, onSend: (String) -> Unit, onDismiss: () -> Unit) {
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
                OutlinedButton(onClick = onDismiss, shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f).heightIn(min = 52.dp)) { Text("Yopish") }
                supportPhone?.let { p ->
                    Button(onClick = { context.dial(p) }, shape = RoundedCornerShape(10.dp), colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.weight(1.3f).heightIn(min = 52.dp)) { Text("Qo‘ng‘iroq qilish") }
                }
            }
        }
    }
}
