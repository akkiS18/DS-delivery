package com.dsdelivery.admin.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.core.OutMessage
import com.dsdelivery.admin.core.OutState
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.ThreadDto
import com.dsdelivery.admin.data.ThreadOrderDto
import com.dsdelivery.admin.data.TicketActionResponse
import com.dsdelivery.admin.data.TodayOrderDto
import com.dsdelivery.admin.ui.kit.BarIcon
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.DetailHeader
import com.dsdelivery.admin.ui.kit.DotsMenu
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.ErrorState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.LoadingSkeleton
import com.dsdelivery.admin.ui.kit.MenuAction
import com.dsdelivery.admin.ui.kit.MenuLines
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.toneColors
import java.time.Instant
import kotlinx.coroutines.launch

// One conversation, the whole screen, like a messenger (mockup approved by the owner on 2026-12-21).

private data class Confirm(val title: String, val text: String, val button: String, val danger: Boolean = false, val run: () -> Unit)

/**
 * A message shows at once and is sent by the app's outbox, so leaving the chat does not stop it. The server decides who may write: the first answer
 * takes an open conversation, somebody else's has to be taken over first.
 */
@Composable
internal fun TicketScreen(id: String, onBack: () -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val me = app.session.account.value?.telegramUserId
    var thread by remember(id) { mutableStateOf<ThreadDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val gate = remember(id) { LoadGate() }
    var draft by rememberSaveable(id) { mutableStateOf(app.outbox.drafts[id].orEmpty()) }
    var confirm by remember { mutableStateOf<Confirm?>(null) }
    var orderOpen by rememberSaveable(id) { mutableStateOf(false) }
    val outAll by app.outbox.out.collectAsStateWithLifecycle()
    val delivered by app.outbox.delivered.collectAsStateWithLifecycle()
    val refused by app.outbox.refused.collectAsStateWithLifecycle()
    val out = outAll[id].orEmpty()
    val list = rememberLazyListState()

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.ticket(id)) {
                is ApiResult.Ok -> { thread = r.data; offline = false; app.outbox.settle(id, r.data.messages) }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> if (r.code == 404) { onMessage("Murojaat topilmadi."); onBack() } else offline = true
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(id, intervalMs = 4_000) { load() }
    LaunchedEffect(delivered) { if (delivered > 0) load(force = true) }
    LaunchedEffect(refused) {
        val r = refused?.takeIf { it.ticketId == id } ?: return@LaunchedEffect
        app.outbox.refused.value = null
        draft = app.outbox.drafts[id].orEmpty()
        onMessage(failText(r.why))
        load(force = true)
    }
    DisposableEffect(id) {
        app.notifier.openTicket = id
        app.notifier.clearConversation(id)
        onDispose { if (app.notifier.openTicket == id) app.notifier.openTicket = null }
    }

    fun write(text: String) {
        draft = text
        if (text.isEmpty()) app.outbox.drafts.remove(id) else app.outbox.drafts[id] = text
    }

    /** Runs one ticket action; whatever the answer, the thread is reloaded (a refusal usually means someone else changed it first). */
    fun act(done: String?, call: suspend (key: String) -> ApiResult<TicketActionResponse>) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                val res = unwrap(call(newKey()), onMessage)
                if (res != null && done != null) onMessage(done)
                load(force = true)
            } finally { busy = false }
        }
    }

    val t = thread
    val order = t?.order?.takeIf { it.code != NO_ORDER }
    if (orderOpen && order != null) {
        BackHandler { orderOpen = false }
        OrderOfChat(order.code, onBack = { orderOpen = false }, onMessage = onMessage)
        return
    }

    val rows = remember(t, out) { t?.let { chatRows(it.messages, out, it.others.map { o -> o.name }, it.customerSeenAt) }.orEmpty().asReversed() }
    // The list is drawn from the bottom, so the newest message is index 0. Our own always comes into view; the customer's only when we are near it.
    val newest = rows.firstOrNull()
    LaunchedEffect(newest?.key) { if (newest is ChatRow.Out || list.firstVisibleItemIndex <= 2) list.animateScrollToItem(0) }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding()) {
        val status = t?.ticket?.status
        val mine = t?.ticket?.mine == true
        val phone = t?.customer?.phone?.takeIf { dialable(it).isNotEmpty() }
        ChatHeader(
            name = t?.customer?.name ?: if (t == null) "" else "Ismsiz mijoz",
            under = when {
                offline -> "Ulaniş kutilmoqda…"
                t == null -> "Yuklanmoqda…"
                else -> chatSubtitle(order != null, t.customer.earlierOrders, t.customer.viaApp)
            },
            onBack = onBack, onCall = phone?.let { number -> { dial(context, number) } },
            menu = if (t == null) emptyList() else buildList {
                if (status == "IN_PROGRESS" && mine) {
                    add(MenuAction("Hal qilindi", DsIcons.Check, Tone.OK) {
                        confirm = Confirm("Hal qilindimi?", "Mijozga «murojaatingiz hal qilindi» deb xabar boradi.", "Ha, hal qilindi") {
                            act("Hal qilindi.") { app.repository.resolveTicket(id, it) }
                        }
                    })
                    t.others.forEach { o ->
                        add(MenuAction("${o.name}ga ötkaziş", DsIcons.Swap) {
                            confirm = Confirm("Ötkazilsinmi?", "Murojaat ${o.name}ga ötadi; unga xabar boradi.", "Ha, ötkaziş") {
                                act("${o.name}ga ötkazildi.") { k -> app.repository.reassignTicket(id, k, o.telegramId) }
                            }
                        })
                    }
                }
                if (status == "OPEN") add(MenuAction("Men oldim", DsIcons.Check) { act("Murojaat sizga olindi.") { app.repository.claimTicket(id, it) } })
                if (order != null) add(MenuAction("Buyurtmani oçiş", DsIcons.Receipt) { orderOpen = true })
                if (phone != null) add(MenuAction("Telefon raqamidan nusxa", DsIcons.Copy) { clipboard.setText(AnnotatedString(dialable(phone))) })
            },
        )
        if (order != null) OrderStrip(order) { orderOpen = true }
        if (t == null) {
            Box(Modifier.weight(1f).padding(16.dp)) { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
        } else {
            LazyColumn(
                Modifier.weight(1f).fillMaxWidth(), state = list, reverseLayout = true, contentPadding = PaddingValues(10.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.Bottom),
            ) {
                if (status == "RESOLVED") item(key = "done", contentType = "pill") { Pill("Hal qilindi" + (t.ticket.resolvedAt?.let { " · ${stampOf(it)}" } ?: ""), Tone.OK) }
                items(rows, key = { it.key }, contentType = { it::class }) { row ->
                    when (row) {
                        is ChatRow.Day -> Pill(row.label, Tone.NEUTRAL)
                        is ChatRow.Bubble -> MessageBubble(row, onDelete = {
                            confirm = Confirm("Xabar öçirilsinmi?", "Mijoz uni ilovada boşqa körmaydi. Sizda xira bölib qoladi.", "Ha, öçiriş", danger = true) {
                                act(null) { app.repository.deleteTicketMessage(id, row.m.id) }
                            }
                        })
                        is ChatRow.Out -> OutBubble(row.m) { app.outbox.retry(id, row.m.key) }
                    }
                }
            }

            val owner = t.ticket.assignedAdminName ?: "boşqa administrator"
            when {
                status == "OPEN" || (status == "IN_PROGRESS" && mine) -> ChatInput(
                    draft, ::write, hint = if (status == "OPEN" && out.isEmpty()) "Javob yozsangiz, murojaat sizga ötadi" else null,
                    onSend = { app.outbox.post(id, draft, known = t.messages.mapTo(HashSet()) { it.id }); write("") },
                )
                status == "IN_PROGRESS" -> ChatStrip("Hozir $owner javob beryapti", "Menga ötkaziş", DsIcons.Swap, busy, enabled = me != null) {
                    confirm = Confirm("Menga ötkazilsinmi?", "Murojaat endi sizda böladi: $owner unga yoza olmaydi.", "Ha, menga") { act(null) { k -> app.repository.reassignTicket(id, k, me.orEmpty()) } }
                }
                else -> ChatStrip(null, "Qayta oçiş", DsIcons.Reopen, busy) { act(null) { app.repository.reopenTicket(id, it) } }
            }
        }
    }

    confirm?.let { c ->
        ConfirmDialog(
            title = c.title, message = c.text, confirmText = c.button, onConfirm = { confirm = null; c.run() }, onDismiss = { confirm = null },
            danger = c.danger, busy = busy, dismissText = "Yöq",
        )
    }
}

@Composable
internal fun ChatHeader(name: String, under: String, onBack: () -> Unit, onCall: (() -> Unit)?, menu: List<MenuAction>, callLabel: String = "Mijozga qönğiroq") {
    val colors = MaterialTheme.colorScheme
    Surface(color = colors.surface) {
        Column {
            Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                BarIcon(DsIcons.Back, "Orqaga", onBack)
                Initial(name, 40.dp)
                Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                    Text(name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(under, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (onCall != null) BarIcon(DsIcons.Phone, callLabel, onCall)
                if (menu.isNotEmpty()) DotsMenu(menu)
            }
            HorizontalDivider(color = colors.outline.copy(alpha = 0.6f))
        }
    }
}

/** What the conversation is about, on one line under the header. A tap opens the order. */
@Composable
private fun OrderStrip(o: ThreadOrderDto, onOpen: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val (label, tone) = orderStatusLabel(o.status)
    Surface(onClick = onOpen, color = colors.surface) {
        Column {
            Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(DsIcons.Receipt, contentDescription = null, tint = colors.onSurfaceVariant, modifier = Modifier.size(20.dp))
                Column(Modifier.weight(1f)) {
                    Text("#${o.code} · ${o.restaurantName}", style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        listOfNotNull(o.items?.ifBlank { null }, somText(o.totalSom)).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(label, style = MaterialTheme.typography.labelMedium, color = toneColors(tone).first, maxLines = 1)
                Icon(DsIcons.Right, contentDescription = "Buyurtmani oçiş", tint = colors.onSurfaceVariant, modifier = Modifier.size(16.dp))
            }
            HorizontalDivider(color = colors.outline.copy(alpha = 0.6f))
        }
    }
}

/** A small label in the middle: the day, or that the conversation is closed. */
@Composable
internal fun Pill(text: String, tone: Tone) {
    val (fg, bg) = toneColors(tone)
    Box(Modifier.fillMaxWidth().padding(vertical = 5.dp), contentAlignment = Alignment.Center) {
        Text(
            text, style = MaterialTheme.typography.labelSmall, color = if (tone == Tone.NEUTRAL) MaterialTheme.colorScheme.onSurface else fg,
            modifier = Modifier.background(bg, CircleShape).padding(horizontal = 12.dp, vertical = 5.dp),
        )
    }
}

private val MINE = RoundedCornerShape(16.dp, 16.dp, 4.dp, 16.dp)
private val THEIRS = RoundedCornerShape(16.dp, 16.dp, 16.dp, 4.dp)

/** The text with its small print (time, state) in the corner: on the same line when there is room, else on the next one. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BubbleBody(text: String, struck: Boolean, above: String?, meta: @Composable () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.padding(horizontal = 11.dp, vertical = 7.dp)) {
        if (above != null) Text(above, style = MaterialTheme.typography.labelSmall, color = colors.primary, maxLines = 1)
        FlowRow(horizontalArrangement = Arrangement.End) {
            Text(
                text, style = MaterialTheme.typography.bodyLarge, color = if (struck) colors.onSurfaceVariant else colors.onSurface,
                textDecoration = if (struck) TextDecoration.LineThrough else null, modifier = Modifier.padding(end = 8.dp),
            )
            Row(Modifier.align(Alignment.Bottom), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) { meta() }
        }
    }
}

@Composable
private fun Meta(text: String, color: Color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.8f)) =
    Text(text, style = MaterialTheme.typography.labelSmall.merge(AmountStyle), color = color, maxLines = 1)

@Composable
private fun bubbleWidth(): Modifier = Modifier.widthIn(max = (LocalConfiguration.current.screenWidthDp * 0.78f).dp)

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun MessageBubble(row: ChatRow.Bubble, onDelete: (() -> Unit)?) {
    val m = row.m
    val clipboard = LocalClipboardManager.current
    val ours = m.from == "ADMIN"
    var menu by remember { mutableStateOf(false) }
    val shape = if (ours) MINE else THEIRS
    Box(Modifier.fillMaxWidth(), contentAlignment = if (ours) Alignment.CenterEnd else Alignment.CenterStart) {
        Box {
            Surface(
                shape = shape, color = if (m.deleted) MaterialTheme.colorScheme.surfaceVariant else if (ours) BubbleMine else BubbleTheirs,
                modifier = bubbleWidth().then(if (menu) Modifier.border(2.dp, MaterialTheme.colorScheme.primary, shape) else Modifier)
                    .combinedClickable(onClick = {}, onLongClick = { menu = true }, onLongClickLabel = "Amallar"),
            ) {
                BubbleBody(m.text, struck = m.deleted, above = row.by) {
                    if (m.deleted) Meta("öçirildi")
                    Meta(clockOf(m.at).orEmpty())
                    if (ours && !m.deleted) {
                        if (m.failed) Meta("yetkazilmadi", UrgentColor)
                        else Icon(
                            if (row.seen) DsIcons.Read else DsIcons.Sent, contentDescription = if (row.seen) "Öqildi" else "Yuborildi",
                            tint = OkColor, modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                MenuLines(
                    listOfNotNull(
                        MenuAction("Nusxa oliş", DsIcons.Copy) { clipboard.setText(AnnotatedString(m.text)) },
                        // Only our own words can be taken back (the "first-" bubble is the customer's opening message).
                        onDelete?.takeIf { ours && !m.deleted && !m.id.startsWith("first-") }?.let { MenuAction("Öçiriş", DsIcons.Trash, Tone.URGENT, onClick = it) },
                    ),
                ) { menu = false }
            }
        }
    }
}

/** A message that is not in the conversation yet: on its way, or stopped by the connection. */
@Composable
internal fun OutBubble(m: OutMessage, onRetry: () -> Unit) {
    val failed = m.state == OutState.FAILED
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Surface(shape = MINE, color = BubbleMine, modifier = bubbleWidth()) {
            BubbleBody(m.text, struck = false, above = null) {
                Meta(clockOf(Instant.ofEpochMilli(m.atMs).toString()).orEmpty())
                if (!failed) Icon(DsIcons.Clock, contentDescription = "Yuborilmoqda", tint = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.8f), modifier = Modifier.size(13.dp))
            }
        }
        if (failed) Surface(onClick = onRetry, shape = MaterialTheme.shapes.medium, color = toneColors(Tone.URGENT).second) {
            Row(Modifier.heightIn(min = 48.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(DsIcons.Reopen, contentDescription = null, tint = UrgentColor, modifier = Modifier.size(16.dp))
                Text("Yuborilmadi. Qayta yuboriş", style = MaterialTheme.typography.labelMedium, color = UrgentColor)
            }
        }
    }
}

/** The message box and the round send button. Enter makes a new line: an answer to a customer is sent on purpose, with the button. */
@Composable
internal fun ChatInput(text: String, onChange: (String) -> Unit, hint: String?, sending: Boolean = false, onSend: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val ready = text.isNotBlank() && !sending
    Surface(color = colors.surface) {
        Column {
            HorizontalDivider(color = colors.outline.copy(alpha = 0.6f))
            if (hint != null) Text(
                hint, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp, start = 16.dp, end = 16.dp),
            )
            Row(Modifier.fillMaxWidth().padding(start = 10.dp, end = 6.dp, top = 7.dp, bottom = 7.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                BasicTextField(
                    value = text, onValueChange = { if (it.length <= MAX_REPLY) onChange(it) }, maxLines = 5, cursorBrush = SolidColor(colors.primary),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.onSurface),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier.weight(1f).semantics { contentDescription = "Xabar" },
                    decorationBox = { field ->
                        Box(
                            Modifier.heightIn(min = 48.dp).background(colors.surfaceVariant, RoundedCornerShape(24.dp)).padding(horizontal = 16.dp, vertical = 12.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            if (text.isEmpty()) Text("Xabar", style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant)
                            field()
                        }
                    },
                )
                Surface(
                    onClick = onSend, enabled = ready, shape = CircleShape, color = if (ready) colors.primary else Color.Transparent,
                    contentColor = if (ready) colors.onPrimary else colors.onSurfaceVariant, modifier = Modifier.size(48.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (sending) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                        else Icon(DsIcons.Send, contentDescription = "Yuboriş", modifier = Modifier.size(23.dp))
                    }
                }
            }
        }
    }
}

/** In place of the message box when this administrator may not write: why, and the one way to change that. */
@Composable
private fun ChatStrip(why: String?, button: String, icon: ImageVector, busy: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(color = colors.surface) {
        Column(Modifier.fillMaxWidth()) {
            HorizontalDivider(color = colors.outline.copy(alpha = 0.6f))
            Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                if (why != null) Text(why, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, textAlign = TextAlign.Center)
                PrimaryButton(button, onClick, enabled = enabled, loading = busy, icon = icon)
            }
        }
    }
}

/** The order of the conversation, on its usual card. Back returns to the chat with the draft untouched. */
@Composable
private fun OrderOfChat(code: String, onBack: () -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var order by remember { mutableStateOf<TodayOrderDto?>(null) }
    var failed by remember { mutableStateOf(false) }
    suspend fun load() {
        when (val r = app.repository.orderHistory(q = code)) {
            is ApiResult.Ok -> { order = r.data.list.firstOrNull { it.code == code } ?: order; failed = order == null }
            is ApiResult.Unauthorized -> app.watcher.signOutLocally()
            else -> if (order == null) failed = true
        }
    }
    LifecyclePollEffect(code, intervalMs = 15_000) { load() }
    val plain = remember { ProblemActions(fetchedAtMs = 0L, busyKey = null, onCall = { _, _ -> }, onQuiet = {}, onResolve = {}, openLabel = { null }, onOpen = {}, onMessage = onMessage) }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        DetailHeader("Buyurtma #$code", onBack)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp)) {
            val o = order
            when {
                o != null -> OrderCard(o, emptyList(), plain, 0L, onChat = { onBack() }, onManaged = { scope.launch { load() } })
                failed -> ErrorState(onRetry = { failed = false; scope.launch { load() } })
                else -> LoadingSkeleton(cards = 1)
            }
        }
    }
}
