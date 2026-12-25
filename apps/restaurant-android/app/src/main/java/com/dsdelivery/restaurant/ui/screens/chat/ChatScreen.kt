package com.dsdelivery.restaurant.ui.screens.chat

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Done
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PhoneCallback
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.dsdelivery.restaurant.data.api.dto.ChatMessageDto
import com.dsdelivery.restaurant.data.api.dto.ChatThreadDto
import com.dsdelivery.restaurant.data.chat.ChatCenter
import com.dsdelivery.restaurant.data.chat.PendingMessage
import com.dsdelivery.restaurant.data.model.formatClock
import com.dsdelivery.restaurant.data.model.parseIsoMillis
import com.dsdelivery.restaurant.ui.components.LoadingView
import com.dsdelivery.restaurant.ui.theme.BrandMintLight
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.ErrorBg
import com.dsdelivery.restaurant.ui.theme.ErrorText
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import com.dsdelivery.restaurant.ui.theme.WarningText
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.filled.HeadsetMic
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import com.dsdelivery.restaurant.ui.components.Avatar
import com.dsdelivery.restaurant.ui.components.NoticeStrip
import com.dsdelivery.restaurant.ui.components.NoticeTone
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.DividerLine
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.InkSoft
import com.dsdelivery.restaurant.ui.theme.SwitchOff
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

private val ZONE: ZoneId = ZoneId.of("Asia/Tashkent")
private val MONTHS = listOf("yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr")
private const val THREAD_POLL_MS = 5_000L
private const val TEXT_MAX = 1000

private fun dayOf(iso: String?): LocalDate? = parseIsoMillis(iso)?.let { Instant.ofEpochMilli(it).atZone(ZONE).toLocalDate() }
/** "Bugun", "Kecha", "20-dekabr". */
internal fun dayText(iso: String?): String {
    val d = dayOf(iso) ?: return ""
    val today = LocalDate.now(ZONE)
    return when (d) { today -> "Bugun"; today.minusDays(1) -> "Kecha"; else -> "${d.dayOfMonth}-${MONTHS[d.monthValue - 1]}" }
}
/** Time today, otherwise the day. */
internal fun whenText(iso: String?): String = if (dayOf(iso) == LocalDate.now(ZONE)) clock(iso) else dayText(iso)
private fun clock(iso: String?): String = parseIsoMillis(iso)?.let(::formatClock) ?: ""
private fun money(som: Long): String = "%,d".format(som).replace(',', ' ').replace('.', ' ') + " so‘m"

/** Opens the phone's dialler with the number; the person presses the call button. */
fun Context.dial(phone: String) {
    runCatching { startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        .onFailure { Toast.makeText(this, "Raqam: $phone", Toast.LENGTH_LONG).show() }
}

private val DS_QUICK = listOf("To‘lov haqida", "Menyu haqida", "Ilova haqida")
private val DS_ORDER_QUICK = listOf("Rahmat", "Kutyapmiz", "Haydovchi keldi")
private val FEEDBACK_QUICK = listOf("Uzr so‘raymiz", "Hisobga olamiz", "Rahmat")
private val MOVE_REASONS = listOf("DELIVERY" to "Yetkazib berish haqida", "APP" to "Ilova haqida", "PAYMENT" to "To‘lov haqida")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(viewModel: ChatViewModel, center: ChatCenter, orderCode: String?, orderId: String?, topic: ChatTopic?, onBack: () -> Unit, onOpenOrder: (String) -> Unit) {
    val state by viewModel.state.collectAsState()
    val outbox by center.outbox.collectAsState()
    val phone by center.supportPhone.collectAsState()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    val thread = state.thread
    val feedback = thread?.chat?.kind == "FEEDBACK"
    val code = thread?.chat?.orderCode ?: orderCode
    val order = thread?.chat?.orderId ?: orderId
    // Messages of this conversation that are still on the phone.
    val pending = outbox.filter { m -> m.target.chatId?.let { it == thread?.chat?.id } ?: (!feedback && m.target.orderId == order) }
    var draft by rememberSaveable { mutableStateOf(topic?.draft.orEmpty()) }
    var chosenTopic by rememberSaveable { mutableStateOf(topic) }
    var confirmMove by rememberSaveable { mutableStateOf(false) }

    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { while (true) { viewModel.load(); delay(THREAD_POLL_MS) } }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { viewModel.onHidden() }
    LaunchedEffect(state.notice) { state.notice?.let { snackbar.showSnackbar(it); viewModel.dismissNotice() } }
    LaunchedEffect(state.moved) { if (state.moved) { Toast.makeText(context, "DSga yuborildi", Toast.LENGTH_SHORT).show(); onBack() } }

    if (confirmMove) MoveDialog(busy = state.busy, onSend = { confirmMove = false; viewModel.moveToDs(it) }, onDismiss = { confirmMove = false })

    Scaffold(
        topBar = {
            Column {
                Row(modifier = Modifier.fillMaxWidth().background(Color.White).statusBarsPadding().heightIn(min = 60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Orqaga", tint = Ink) }
                    Avatar(if (feedback) customerColor(code ?: thread?.chat?.id) else BrandPrimary, 42.dp) {
                        Icon(if (feedback) Icons.Default.Person else Icons.Default.HeadsetMic, contentDescription = null, tint = Color.White, modifier = Modifier.size(22.dp))
                    }
                    Column(modifier = Modifier.weight(1f).padding(start = 12.dp)) {
                        Text(if (feedback) "Mijoz" + (code?.let { " #$it" } ?: "") else "DS yordam", fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold, color = Ink, maxLines = 1)
                        Text(if (feedback) dayText(thread?.chat?.createdAt).lowercase() else "DS Delivery", fontSize = 13.sp, lineHeight = 17.sp, color = TextSecondary)
                    }
                    phone?.takeIf { !feedback }?.let { p -> IconButton(onClick = { context.dial(p) }) { Icon(Icons.Outlined.Phone, contentDescription = "DSga qo‘ng‘iroq qilish", tint = BrandPrimary) } }
                }
                HorizontalDivider(color = DividerLine)
            }
        },
        snackbarHost = { SnackbarHost(snackbar) }
    ) { inner ->
        Column(modifier = Modifier.fillMaxSize().padding(inner).imePadding().background(MaterialTheme.colorScheme.background)) {
            if (state.offline) {
                NoticeStrip("Internet yo‘q", NoticeTone.DANGER, icon = Icons.Default.WifiOff)
            }
            if (!feedback && order != null && code != null) OrderHead(thread, code) { onOpenOrder(order) }

            if (state.loading && thread == null) LoadingView(message = "Yuklanmoqda...", modifier = Modifier.weight(1f).fillMaxWidth())
            else Messages(thread, pending, feedback, state, viewModel, center, phone, onMove = { confirmMove = true }, modifier = Modifier.weight(1f))

            if (thread == null || thread.chat.status == "OPEN") {
                val quick = if (feedback) FEEDBACK_QUICK else if (order != null) DS_ORDER_QUICK else DS_QUICK
                Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    // A tap only fills the field: the person still sees the text before it goes.
                    quick.forEach { q ->
                        Surface(onClick = { draft = if (draft.isBlank()) q else "${draft.trimEnd()} $q" }, color = Color.White, shape = CircleShape) {
                            Text(q, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = BrandPrimaryDark, modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp))
                        }
                    }
                }
                chosenTopic?.let { t ->
                    Row(modifier = Modifier.padding(start = 16.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Mavzu: ${t.label}", style = MaterialTheme.typography.labelLarge, color = BrandPrimary)
                        IconButton(onClick = { chosenTopic = null }) { Icon(Icons.Default.Close, contentDescription = "Mavzuni olib tashlash", modifier = Modifier.size(18.dp)) }
                    }
                }
                Row(modifier = Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, top = 4.dp, bottom = 10.dp), verticalAlignment = Alignment.Bottom) {
                    Box(modifier = Modifier.weight(1f).heightIn(min = 48.dp).background(Color.White, RoundedCornerShape(24.dp)).padding(horizontal = 18.dp, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
                        val hint = if (feedback) "Javob yozing" else "Xabar"
                        if (draft.isEmpty()) Text(hint, fontSize = 16.sp, color = TextSecondary)
                        BasicTextField(
                            value = draft, onValueChange = { draft = it.take(TEXT_MAX) }, maxLines = 5, textStyle = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, color = Ink),
                            cursorBrush = SolidColor(BrandPrimary), modifier = Modifier.fillMaxWidth().semantics { contentDescription = hint }
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    IconButton(
                        onClick = { viewModel.send(draft, chosenTopic); draft = ""; chosenTopic = null }, enabled = draft.isNotBlank(), modifier = Modifier.size(48.dp),
                        colors = IconButtonDefaults.iconButtonColors(containerColor = BrandPrimary, contentColor = Color.White, disabledContainerColor = Color(0xFFC9D5D2), disabledContentColor = Color.White)
                    ) { Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Yuborish") }
                }
            }
        }
    }
}

@Composable
private fun OrderHead(thread: ChatThreadDto?, code: String, onOpen: () -> Unit) {
    Surface(color = Color.White, onClick = onOpen) {
        Column {
            Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(width = 3.dp, height = 36.dp).background(BrandPrimary, CircleShape))
                Column(modifier = Modifier.weight(1f).padding(start = 10.dp)) {
                    Text("Buyurtma #$code" + (thread?.order?.let { " · ${money(it.totalSom)}" } ?: ""), fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold, color = BrandPrimaryDark)
                    thread?.order?.items?.let { Text(it, fontSize = 14.sp, lineHeight = 19.sp, color = TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                }
                Icon(Icons.Default.ChevronRight, contentDescription = "Buyurtmani ochish", tint = SwitchOff)
            }
            HorizontalDivider(color = DividerLine)
        }
    }
}

/** What the customer rated (if anything), the promise about anonymity and the way out to DS. */
@Composable
private fun FeedbackHead(thread: ChatThreadDto, onMove: () -> Unit) {
    Card(
        shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Color.White), elevation = CardDefaults.cardElevation(0.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp)) {
            thread.rating?.let { r ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("★".repeat(r.stars.coerceIn(0, 5)) + "☆".repeat(5 - r.stars.coerceIn(0, 5)), color = WarningOrange, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                    r.reasons?.firstOrNull()?.let {
                        Surface(color = WarningBg, shape = RoundedCornerShape(8.dp)) { Text(it, color = WarningText, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)) }
                    }
                }
                r.note?.takeIf { it.isNotBlank() }?.let { Text("“$it”", modifier = Modifier.padding(top = 4.dp)) }
            }
            thread.order?.items?.let { Text(it, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp), maxLines = 2, overflow = TextOverflow.Ellipsis) }
            HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)
            Row(modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(onClick = onMove), verticalAlignment = Alignment.CenterVertically) {
                Text("Taom haqida emas: DSga yuborish", color = BrandPrimary, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = BrandPrimary)
            }
        }
    }
}

@Composable
private fun Messages(thread: ChatThreadDto?, pending: List<PendingMessage>, feedback: Boolean, state: ChatUiState, viewModel: ChatViewModel, center: ChatCenter, phone: String?, onMove: () -> Unit, modifier: Modifier) {
    val messages = thread?.messages.orEmpty()
    val list = rememberLazyListState()
    val context = LocalContext.current
    // Newest at the bottom: a reversed list keeps the last message above the keyboard.
    LaunchedEffect(messages.lastOrNull()?.id, pending.size) { list.scrollToItem(0) }
    LazyColumn(state = list, reverseLayout = true, modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.Bottom), contentPadding = androidx.compose.foundation.layout.PaddingValues(12.dp)) {
        if (pending.isNotEmpty() && state.offline && phone != null && !feedback) item(key = "call") {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Row(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Shoshilinch bo‘lsa, qo‘ng‘iroq qiling.", modifier = Modifier.weight(1f))
                    OutlinedButton(onClick = { context.dial(phone) }) { Text("Qo‘ng‘iroq") }
                }
            }
        }
        items(pending.reversed(), key = { it.key }) { m -> PendingBubble(m, onRetry = { center.retry(m.key) }, onDiscard = { center.discard(m.key) }) }
        items(messages.indices.reversed().toList(), key = { messages[it].id }) { i ->
            val m = messages[i]
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (i == 0 || dayOf(messages[i - 1].at) != dayOf(m.at)) {
                    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Surface(color = Color(0xFFDCE6E3), shape = CircleShape) { Text(dayText(m.at), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = InkSoft, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) }
                    }
                }
                if (m.call != null) CallCard(m, state.busy) { viewModel.cancelCall(m.id) } else Bubble(m)
            }
        }
        if (messages.isEmpty() && pending.isEmpty() && !state.offline) item(key = "empty") {
            Text("Savolingizni yozing", color = TextSecondary, fontSize = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp))
        }
        // A customer's conversation starts with what they rated, like the first message in it.
        if (feedback && thread != null) item(key = "rating") { FeedbackHead(thread, onMove) }
    }
}

@Composable
private fun Bubble(m: ChatMessageDto) {
    val mine = m.from == "RESTAURANT"
    val soft = if (mine) Color(0xFFD8F1E6) else TextSecondary
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Surface(
            color = if (mine) BrandPrimary else Color.White, modifier = Modifier.widthIn(max = 300.dp),
            shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomStart = if (mine) 20.dp else 6.dp, bottomEnd = if (mine) 6.dp else 20.dp)
        ) {
            Column(modifier = Modifier.padding(start = 14.dp, end = 14.dp, top = 9.dp, bottom = 7.dp)) {
                m.topic?.let { Text(it, fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, color = if (mine) soft else BrandPrimary) }
                Text(m.text.orEmpty(), fontSize = 16.sp, lineHeight = 22.sp, color = if (mine) Color.White else Ink)
                Row(modifier = Modifier.align(Alignment.End), verticalAlignment = Alignment.CenterVertically) {
                    Text(clock(m.at), fontSize = 13.sp, lineHeight = 16.sp, color = soft)
                    if (mine) Icon(if (m.seen) Icons.Default.DoneAll else Icons.Default.Done, contentDescription = if (m.seen) "O‘qildi" else "Yuborildi", tint = soft, modifier = Modifier.padding(start = 4.dp).size(16.dp))
                }
            }
        }
    }
}

@Composable
private fun PendingBubble(m: PendingMessage, onRetry: () -> Unit, onDiscard: () -> Unit) {
    Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        Surface(color = ErrorBg, shape = RoundedCornerShape(20.dp), modifier = Modifier.widthIn(max = 300.dp)) {
            Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                Text(m.text, style = MaterialTheme.typography.bodyLarge)
                Row(modifier = Modifier.align(Alignment.End), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Schedule, contentDescription = null, tint = ErrorText, modifier = Modifier.size(14.dp))
                    Text(if (m.error == null) " Kutmoqda" else " Yuborilmadi", style = MaterialTheme.typography.labelMedium, color = ErrorText)
                }
            }
        }
        Text(m.error ?: "Internet kelganda o‘zi yuboriladi.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row {
            TextButton(onClick = onDiscard) { Text("O‘chirish", color = ErrorText) }
            TextButton(onClick = onRetry) { Text("Hozir qayta yuborish") }
        }
    }
}

@Composable
private fun CallCard(m: ChatMessageDto, busy: Boolean, onCancel: () -> Unit) {
    val waiting = m.call?.state == "WAITING"
    Card(
        shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = if (waiting) BorderStroke(1.dp, BrandPrimary) else null, modifier = Modifier.fillMaxWidth()
    ) {
        Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Default.PhoneCallback, contentDescription = null, tint = BrandPrimary, modifier = Modifier.background(BrandMintLight, CircleShape).padding(9.dp).size(20.dp))
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text("Qo‘ng‘iroq so‘raldi • ${clock(m.at)}", fontWeight = FontWeight.Bold)
                Text(m.call?.phone.orEmpty(), style = MaterialTheme.typography.bodyMedium)
                Text(
                    when (m.call?.state) { "WAITING" -> "Operator javobi kutilmoqda"; "DONE" -> "Operator qo‘ng‘iroq qildi"; else -> "Bekor qilindi" },
                    style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold, color = if (waiting) WarningText else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (waiting) TextButton(onClick = onCancel, enabled = !busy) { Text("Bekor qilish") }
        }
    }
}

@Composable
private fun MoveDialog(busy: Boolean, onSend: (String) -> Unit, onDismiss: () -> Unit) {
    var reason by rememberSaveable { mutableStateOf(MOVE_REASONS.first().first) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("DSga yuborasizmi?", fontWeight = FontWeight.Bold) },
        text = {
            Column {
                Text("Fikr taom haqida bo‘lmasa, mijozga DS yordam javob beradi. Suhbat sizning ro‘yxatingizdan chiqadi.")
                Spacer(Modifier.size(8.dp))
                MOVE_REASONS.forEach { (id, label) ->
                    Row(modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected = reason == id, role = Role.RadioButton) { reason = id }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = reason == id, onClick = null)
                        Spacer(Modifier.width(12.dp))
                        Text(label)
                    }
                }
            }
        },
        confirmButton = { Button(onClick = { onSend(reason) }, enabled = !busy, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Yuborish") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Yopish") } }
    )
}
