package com.dsdelivery.admin.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.Alignment
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.TodayOrderDto
import kotlinx.coroutines.launch

/** Who the chat icon was pressed for. [ticketId] = the order already has an open conversation. */
data class ChatTarget(val code: String, val customer: String, val restaurant: String, val viaTelegram: Boolean, val ticketId: String?, val phone: String? = null) {
    companion object {
        fun of(o: TodayOrderDto) = ChatTarget(o.code, o.customer.name ?: "Ismsiz mijoz", o.restaurantName, o.customer.telegramUserId != null, o.openTicketId, o.customer.phone)
    }
}

/** Writing to a customer from an order card: the order's open conversation, or a first message that starts one. */
@Composable
fun OrderChat(target: ChatTarget, onBack: () -> Unit, onMessage: (String) -> Unit) {
    var ticketId by rememberSaveable(target.code) { mutableStateOf(target.ticketId) }
    val id = ticketId
    if (id != null) TicketScreen(id = id, onBack = onBack, onMessage = onMessage)
    else FirstMessage(target, onBack, onSent = { ticketId = it }, onMessage = onMessage)
}

@Composable
private fun FirstMessage(target: ChatTarget, onBack: () -> Unit, onSent: (String) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var text by rememberSaveable(target.code) { mutableStateOf("") }
    val key = rememberSaveable(target.code) { newKey() } // one key per draft: sending again after a lost answer cannot double the message
    var busy by remember { mutableStateOf(false) }

    val context = LocalContext.current
    val phone = target.phone?.takeIf { dialable(it).isNotEmpty() }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()) {
        ChatHeader(target.customer, "${target.restaurant} · #${target.code}", onBack, onCall = phone?.let { number -> { dial(context, number) } }, menu = emptyList())
        Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
            Text(
                if (target.viaTelegram) "Xabar mijozga Telegramda va ilovadagi «Yordam» bölimida boradi."
                else "Xabar ilovadagi «Yordam» bölimida çiqadi: mijoz uni ilovani oçganda köradi. Şoşilinç bölsa, qönğiroq qiling.",
                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
            )
        }
        ChatInput(text, { text = it }, hint = null, sending = busy, onSend = {
            busy = true
            scope.launch {
                val r = unwrap(app.repository.orderChat(target.code, key, text), onMessage)
                busy = false
                if (r != null) onSent(r.ticketId)
            }
        })
    }
}
