package com.dsdelivery.admin.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.core.RESTAURANT_CHAT
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.RestaurantChatMessageDto
import com.dsdelivery.admin.data.RestaurantChatRowDto
import com.dsdelivery.admin.data.RestaurantThreadDto
import com.dsdelivery.admin.data.ThreadMessageDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import kotlinx.coroutines.launch

// "Restoranlar" in Murojaatlar: restaurants write to DS from their app and are answered here. Below them, read-only, what customers and restaurants
// write to each other about the food (owner 2026-12-22: the administrator sees it, gets no notification and does not take part).

/** A conversation that does not exist yet: "new:<restaurantId>|<name>". */
internal const val NEW_RESTAURANT_CHAT = "new:"

@Composable
internal fun RestaurantChatList(onOpen: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var ds by remember { mutableStateOf(app.cache.restaurantChats) }
    var feedback by remember { mutableStateOf<List<RestaurantChatRowDto>>(emptyList()) }
    var offline by remember { mutableStateOf(false) }
    val gate = remember { LoadGate() }
    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.restaurantChats("DS")) {
                is ApiResult.Ok -> { ds = r.data.chats; app.cache.restaurantChats = r.data.chats; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
            (app.repository.restaurantChats("FEEDBACK") as? ApiResult.Ok)?.let { feedback = it.data.chats }
        }
    }
    LifecyclePollEffect(intervalMs = 10_000) { load() }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
        val list = ds
        if (list == null) {
            item(key = "wait", contentType = "placeholder") { Box(Modifier.padding(16.dp)) { ListPlaceholder(offline) { scope.launch { load(force = true) } } } }
        } else {
            if (offline) item(key = "offline", contentType = "notice") { Box(Modifier.padding(16.dp)) { Notice("Ulaniş yöq — röyxat eskirgan bölişi mumkin", Tone.URGENT) } }
            if (list.isEmpty()) item(key = "none") { EmptyState(title = "Restoranlardan xabar yöq", hint = "Restoran ilovasidan yozilsa, şu yerda körinadi.") }
            items(list, key = { it.id }, contentType = { "row" }) { RestaurantChatRow(it) { onOpen(RESTAURANT_CHAT + it.id) } }
            if (feedback.isNotEmpty()) {
                item(key = "h-feedback", contentType = "header") {
                    Text("Mijozlar taom haqida yozgan", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp))
                }
                items(feedback, key = { it.id }, contentType = { "row" }) { RestaurantChatRow(it) { onOpen(RESTAURANT_CHAT + it.id) } }
            }
        }
    }
}

@Composable
private fun RestaurantChatRow(c: RestaurantChatRowDto, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val needs = c.unread > 0 || (c.callWaiting && c.kind == "DS")
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(start = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Initial(c.restaurantName, 50.dp, strong = needs)
        Column(Modifier.weight(1f)) {
            Column(Modifier.padding(end = 14.dp, top = 10.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(c.restaurantName, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(listTime(c.lastAt), style = MaterialTheme.typography.labelMedium.merge(AmountStyle), color = if (needs) colors.primary else colors.onSurfaceVariant, maxLines = 1)
                }
                Text(
                    if (c.callWaiting && c.kind == "DS") "Qönğiroq söradi" else c.orderCode?.let { "Buyurtma #$it" } ?: if (c.kind == "DS") "Umumiy savol" else "Buyurtmasiz",
                    style = MaterialTheme.typography.bodySmall, color = if (c.callWaiting && c.kind == "DS") WarnColor else colors.onSurfaceVariant, maxLines = 1,
                )
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val who = when { c.lastFrom == "ADMIN" -> "Siz: "; c.kind == "DS" -> ""; c.lastFrom == "RESTAURANT" -> "Restoran: "; else -> "Mijoz: " }
                    Text(
                        who + c.lastText.replace('\n', ' '), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                        style = if (needs) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodyMedium, color = if (needs) colors.onSurface else colors.onSurfaceVariant,
                    )
                    if (c.unread > 0) Box(Modifier.defaultMinSize(minWidth = 22.dp, minHeight = 22.dp).background(colors.primary, CircleShape).padding(horizontal = 6.dp), contentAlignment = Alignment.Center) {
                        Text(c.unread.toString(), style = MaterialTheme.typography.labelSmall.merge(AmountStyle), color = colors.onPrimary)
                    }
                }
            }
            HorizontalDivider(color = colors.outline.copy(alpha = 0.5f))
        }
    }
}

/** The bubbles of the usual chat; a conversation between a customer and a restaurant says on each one whose words they are. */
internal fun restaurantChatRows(t: RestaurantThreadDto, out: List<com.dsdelivery.admin.core.OutMessage>): List<ChatRow> {
    val messages = t.messages.map { ThreadMessageDto(id = it.id, from = it.from, text = it.topic?.let { topic -> "$topic\n${it.text}" } ?: it.text, at = it.at, byName = it.byName) }
    val seenAt = t.messages.lastOrNull { it.from == "ADMIN" && it.seen }?.at
    val rows = chatRows(messages, out, t.messages.mapNotNull { it.byName }, seenAt)
    if (t.chat.kind == "DS") return rows
    return rows.map { if (it is ChatRow.Bubble) it.copy(by = if (it.m.from == "RESTAURANT") "Restoran" else "Mijoz") else it }
}

/** One conversation with a restaurant. [key] = "rc:<chatId>", the same id its waiting messages and its notification use. */
@Composable
internal fun RestaurantChatScreen(key: String, onBack: () -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val id = key.removePrefix(RESTAURANT_CHAT)
    var thread by remember(id) { mutableStateOf<RestaurantThreadDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var draft by rememberSaveable(id) { mutableStateOf(app.outbox.drafts[key].orEmpty()) }
    val gate = remember(id) { LoadGate() }
    val outAll by app.outbox.out.collectAsStateWithLifecycle()
    val delivered by app.outbox.delivered.collectAsStateWithLifecycle()
    val refused by app.outbox.refused.collectAsStateWithLifecycle()
    val out = outAll[key].orEmpty()
    val list = rememberLazyListState()

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.restaurantChat(id)) {
                is ApiResult.Ok -> {
                    thread = r.data; offline = false
                    app.outbox.settle(key, r.data.messages.map { ThreadMessageDto(id = it.id, from = it.from, text = it.text, at = it.at) })
                }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> if (r.code == 404) { onMessage("Suhbat topilmadi."); onBack() } else offline = true
                else -> offline = true
            }
        }
    }
    LifecyclePollEffect(id, intervalMs = 4_000) { load() }
    LaunchedEffect(delivered) { if (delivered > 0) load(force = true) }
    LaunchedEffect(refused) {
        val r = refused?.takeIf { it.ticketId == key } ?: return@LaunchedEffect
        app.outbox.refused.value = null
        draft = app.outbox.drafts[key].orEmpty()
        onMessage(failText(r.why))
        load(force = true)
    }
    DisposableEffect(key) {
        app.notifier.openTicket = key
        app.notifier.clearConversation(key)
        onDispose { if (app.notifier.openTicket == key) app.notifier.openTicket = null }
    }
    fun write(text: String) {
        draft = text
        if (text.isEmpty()) app.outbox.drafts.remove(key) else app.outbox.drafts[key] = text
    }

    val t = thread
    val rows = remember(t, out) { t?.let { restaurantChatRows(it, out) }.orEmpty().asReversed() }
    val calls = remember(t) { t?.messages.orEmpty().filter { it.call != null }.associateBy { it.id } }
    val newest = rows.firstOrNull()
    LaunchedEffect(newest?.key) { if (newest is ChatRow.Out || list.firstVisibleItemIndex <= 2) list.animateScrollToItem(0) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()) {
        val readOnly = t?.chat?.kind == "FEEDBACK"
        val phone = t?.chat?.restaurantPhone?.takeIf { dialable(it).isNotEmpty() }
        ChatHeader(
            name = t?.chat?.restaurantName.orEmpty(),
            under = when {
                offline -> "Ulaniş kutilmoqda…"
                t == null -> "Yuklanmoqda…"
                readOnly -> "Mijoz bilan yozişuv" + (t.chat.orderCode?.let { " · #$it" } ?: "")
                else -> t.chat.orderCode?.let { "#$it böyiça" } ?: "Umumiy savollar"
            },
            onBack = onBack, onCall = phone?.let { number -> { dial(context, number) } }, menu = emptyList(), callLabel = "Restoranga qönğiroq",
        )
        t?.order?.let { o ->
            Text(
                listOf("#${o.code}", o.items, somText(o.totalSom)).joinToString(" · "), style = MaterialTheme.typography.bodySmall.merge(AmountStyle), maxLines = 2, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal = 16.dp, vertical = 10.dp),
            )
        }
        t?.rating?.let { r ->
            Text(
                listOfNotNull("${r.stars} yulduz", r.reasons.joinToString(", ").ifEmpty { null }, r.note).joinToString(" · "), style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(start = 16.dp, end = 16.dp, bottom = 10.dp),
            )
        }
        if (t == null) {
            Box(Modifier.weight(1f).padding(16.dp)) { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
        } else {
            LazyColumn(
                Modifier.weight(1f).fillMaxWidth(), state = list, reverseLayout = true, contentPadding = PaddingValues(10.dp), verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.Bottom),
            ) {
                items(rows, key = { it.key }, contentType = { it::class }) { row ->
                    when (row) {
                        is ChatRow.Day -> Pill(row.label, Tone.NEUTRAL)
                        is ChatRow.Bubble -> {
                            val call = calls[row.m.id]
                            if (call == null) MessageBubble(row, onDelete = null)
                            else CallRequest(call, busy, onCall = { number -> dial(context, number) }) {
                                busy = true
                                scope.launch { try { unwrap(app.repository.restaurantCallDone(call.id), onMessage); load(force = true) } finally { busy = false } }
                            }
                        }
                        is ChatRow.Out -> OutBubble(row.m) { app.outbox.retry(key, row.m.key) }
                    }
                }
            }
            if (readOnly) Text(
                if (t.chat.status == "MOVED") "Bu suhbat DSga ötkazilgan: mijozga Murojaatlarda javob beriladi." else "Mijoz va restoran yozişuvi: faqat öqiş uçun.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(16.dp),
            ) else ChatInput(draft, ::write, hint = null, onSend = { app.outbox.post(key, draft, known = t.messages.mapTo(HashSet()) { it.id }); write("") })
        }
    }
}

@Composable
private fun CallRequest(m: RestaurantChatMessageDto, busy: Boolean, onCall: (String) -> Unit, onDone: () -> Unit) {
    val call = m.call ?: return
    val waiting = call.state == "WAITING"
    AdminCard(highlight = if (waiting) Tone.WARN else null) {
        Text("Qönğiroq söradi · ${stampOf(m.at)}", style = MaterialTheme.typography.titleSmall)
        Text(phoneText(call.phone), style = MaterialTheme.typography.titleMedium.merge(AmountStyle))
        if (waiting) {
            PrimaryButton("Qönğiroq qiliş", { onCall(call.phone) }, icon = DsIcons.Phone)
            SecondaryButton("Gaplaşdim", onDone, enabled = !busy, icon = DsIcons.Check)
        } else Text(if (call.state == "DONE") "Qönğiroq qilindi" else "Restoran bekor qildi", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Writing to a restaurant first, from its card. The first message opens the conversation. */
@Composable
internal fun NewRestaurantChat(key: String, onBack: () -> Unit, onSent: (String) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    val restaurantId = key.removePrefix(NEW_RESTAURANT_CHAT).substringBefore('|')
    var text by rememberSaveable(key) { mutableStateOf("") }
    val clientKey = rememberSaveable(key) { newKey() }
    var busy by remember { mutableStateOf(false) }
    // They may already have a general conversation: then that one opens.
    LaunchedEffect(key) {
        (app.repository.restaurantChats("DS") as? ApiResult.Ok)?.data?.chats?.firstOrNull { it.restaurantId == restaurantId && it.orderCode == null }?.let { onSent(RESTAURANT_CHAT + it.id) }
    }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()) {
        ChatHeader(key.substringAfter('|'), "Yangi suhbat", onBack, onCall = null, menu = emptyList())
        Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
            Text(
                "Xabar restoran ilovasidagi «Aloqa» bölimida çiqadi. Restoranda yangi ilova örnatilmagan bölsa, uni körmaydi: qönğiroq qiling.",
                style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
            )
        }
        ChatInput(text, { text = it }, hint = null, sending = busy, onSend = {
            busy = true
            scope.launch {
                val r = unwrap(app.repository.writeToRestaurant(restaurantId, clientKey, text), onMessage)
                busy = false
                r?.chatId?.let { onSent(RESTAURANT_CHAT + it) }
            }
        })
    }
}
