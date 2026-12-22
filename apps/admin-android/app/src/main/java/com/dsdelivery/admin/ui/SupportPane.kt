package com.dsdelivery.admin.ui

import androidx.compose.foundation.ExperimentalFoundationApi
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.core.RESTAURANT_CHAT
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.InboxResponse
import com.dsdelivery.admin.data.TicketRowDto
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SwipeTabStrip
import java.util.UUID
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

internal const val MAX_REPLY = 1000

/** One id per tap. A tap that is retried (no answer was seen) reuses it, so the server applies it only once. */
internal fun newKey(): String = UUID.randomUUID().toString().replace("-", "")

/**
 * "Murojaatlar" (owner 2026-12-21): two lists swiped sideways like the chat folders of Telegram, Faol and Tarix, and a conversation that takes the whole
 * screen. The rules of who may answer are the server's, the same as in the bot. [openId] and [query] live in MainScreen, which hides its bars for a chat
 * and holds the search box. The lists keep their place while a conversation is open.
 */
@Composable
fun SupportPane(openId: String?, onOpen: (String?) -> Unit, query: String, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val kept = rememberSaveableStateHolder()
    val history = remember { TicketHistory { cursor, q -> app.repository.ticketHistory(cursor, q) } }
    val found = remember { TicketHistory { cursor, q -> app.repository.ticketHistory(cursor, q) } }
    if (openId?.startsWith(NEW_RESTAURANT_CHAT) == true) NewRestaurantChat(openId, onBack = { onOpen(null) }, onSent = { onOpen(it) }, onMessage = onMessage)
    else if (openId?.startsWith(RESTAURANT_CHAT) == true) RestaurantChatScreen(openId, onBack = { onOpen(null) }, onMessage = onMessage)
    else if (openId != null) TicketScreen(id = openId, onBack = { onOpen(null) }, onMessage = onMessage)
    else kept.SaveableStateProvider("inbox") { Inbox(history, found, query.trim(), onOpen) }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Inbox(history: TicketHistory, found: TicketHistory, query: String, onOpen: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var inbox by remember { mutableStateOf(app.cache.tickets) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.tickets()) {
                is ApiResult.Ok -> { inbox = r.data; app.cache.tickets = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }
    suspend fun first(list: TicketHistory, q: String) { if (list.start(q) is ApiResult.Unauthorized) app.watcher.signOutLocally() }

    LifecyclePollEffect(intervalMs = 8_000) { load() }

    fun refresh(list: TicketHistory, q: String) {
        if (refreshing) return
        refreshing = true
        scope.launch { try { load(force = true); first(list, q) } finally { refreshing = false } }
    }

    if (query.isNotEmpty()) {
        LaunchedEffect(query) { delay(350); first(found, query) }
        val rows = rememberLazyListState()
        LoadMore(rows, found)
        PullRefresh(onRefresh = { refresh(found, query) }, refreshing = refreshing, modifier = Modifier.fillMaxSize()) {
            LazyColumn(Modifier.fillMaxSize(), state = rows, contentPadding = PaddingValues(bottom = 16.dp)) {
                val active = inbox?.active.orEmpty().filter { matchesTicket(it, query) }
                if (active.isNotEmpty()) {
                    item(key = "h-active", contentType = "header") { GroupTitle("Faol") }
                    items(active, key = { it.id }, contentType = { "ticket" }) { TicketRow(it, query) { onOpen(it.id) } }
                }
                val old = found.rows.orEmpty()
                if (old.isNotEmpty()) item(key = "h-old", contentType = "header") { GroupTitle("Tarix") }
                items(old, key = { "old-${it.id}" }, contentType = { "ticket" }) { TicketRow(it, query) { onOpen(it.id) } }
                if (active.isEmpty() && old.isEmpty() && found.rows != null && !found.loading) {
                    item(key = "none") { EmptyState(title = "Heç narsa topilmadi", hint = "Ism, telefon, buyurtma kodi, restoran yoki yozişmadagi söz böyiça qidiring.") }
                } else historyEnd(found, showEnd = false) { scope.launch { if (found.rows == null) first(found, query) else found.more() } }
            }
        }
        return
    }

    val pager = rememberPagerState { 3 }
    Column(Modifier.fillMaxSize()) {
        SwipeTabStrip(pager, listOf("Faol" to (inbox?.active?.size ?: 0), "Restoranlar" to (app.cache.restaurantChats.orEmpty().count { it.unread > 0 || it.callWaiting }), "Tarix" to 0), fill = true) { scope.launch { pager.animateScrollToPage(it) } }
        PullRefresh(onRefresh = { refresh(history, "") }, refreshing = refreshing, modifier = Modifier.weight(1f).fillMaxWidth()) {
            HorizontalPager(state = pager, modifier = Modifier.fillMaxSize(), beyondBoundsPageCount = 1, key = { it }, verticalAlignment = Alignment.Top) { page ->
                if (page == 0) ActiveList(inbox, offline, onRetry = { scope.launch { load(force = true) } }, onOpen)
                else if (page == 1) RestaurantChatList(onOpen)
                else {
                    LaunchedEffect(Unit) { first(history, "") }
                    val rows = rememberLazyListState()
                    LoadMore(rows, history)
                    LazyColumn(Modifier.fillMaxSize(), state = rows, contentPadding = PaddingValues(bottom = 16.dp)) {
                        val list = history.rows
                        if (list == null) item(key = "wait", contentType = "placeholder") {
                            Box(Modifier.padding(16.dp)) { ListPlaceholder(history.failed) { scope.launch { first(history, "") } } }
                        } else if (list.isEmpty()) item(key = "none") { EmptyState(title = "Tarix böş", hint = "Hal qilingan murojaatlar şu yerda saqlanadi.") }
                        else {
                            items(list, key = { it.id }, contentType = { "ticket" }) { TicketRow(it) { onOpen(it.id) } }
                            historyEnd(history, showEnd = true) { scope.launch { history.more() } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ActiveList(inbox: InboxResponse?, offline: Boolean, onRetry: () -> Unit, onOpen: (String) -> Unit) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
        if (inbox == null) {
            item(key = "wait", contentType = "placeholder") { Box(Modifier.padding(16.dp)) { ListPlaceholder(offline, onRetry) } }
            return@LazyColumn
        }
        if (offline) item(key = "offline", contentType = "notice") { Box(Modifier.padding(16.dp)) { Notice("Ulaniş yöq — röyxat eskirgan bölişi mumkin", Tone.URGENT) } }
        if (inbox.active.isEmpty()) item(key = "none") { EmptyState(title = "Faol murojaat yöq", hint = "Mijoz yozsa, şu yerda körinadi.") }
        items(inbox.active, key = { it.id }, contentType = { "ticket" }) { TicketRow(it) { onOpen(it.id) } }
    }
}

/** Asks for the next ten when the last rows come into view. */
@Composable
private fun LoadMore(state: LazyListState, list: TicketHistory) {
    LaunchedEffect(state, list) {
        snapshotFlow {
            val lastSeen = state.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
            // The row count is part of the value: after a page that did not fill the screen the next one is asked for as well.
            if (lastSeen >= state.layoutInfo.totalItemsCount - 3 && !list.loading && !list.failed && !list.ended) list.rows?.size else null
        }.distinctUntilChanged().collect { if (it != null) list.more() }
    }
}

/** The last line of a paged list: it is loading, it could not load, or there is nothing older. */
private fun LazyListScope.historyEnd(list: TicketHistory, showEnd: Boolean, onRetry: () -> Unit) {
    item(key = "end", contentType = "end") {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
        ) {
            when {
                list.failed && !list.loading -> SecondaryButton("Yuklanmadi. Qayta uriniş", onRetry, Modifier)
                !list.ended -> {
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    Text("Yuklanmoqda", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                showEnd -> Text("Tarix şu yerda tugaydi", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun GroupTitle(text: String) =
    Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp))

/** The first letter in a circle: customers have no pictures here. */
@Composable
internal fun Initial(name: String?, size: Dp, strong: Boolean = true) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(size).background(if (strong) colors.primaryContainer else colors.surfaceVariant, CircleShape), contentAlignment = Alignment.Center) {
        Text(
            name?.trim()?.firstOrNull()?.uppercase() ?: "?",
            style = if (size >= 44.dp) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelLarge,
            color = if (strong) colors.onPrimaryContainer else colors.onSurfaceVariant,
        )
    }
}

/** [text] with every place that matches the search in the warm colour. */
@Composable
private fun marked(text: String, query: String): AnnotatedString {
    if (query.isEmpty()) return AnnotatedString(text)
    val color = WarnColor
    return buildAnnotatedString {
        append(text)
        var at = text.indexOf(query, ignoreCase = true)
        while (at >= 0) {
            addStyle(SpanStyle(color = color, fontWeight = FontWeight.SemiBold), at, at + query.length)
            at = text.indexOf(query, at + query.length, ignoreCase = true)
        }
    }
}

@Composable
private fun TicketRow(t: TicketRowDto, query: String = "", onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val done = t.status == "RESOLVED"
    val name = t.customerName?.ifBlank { null } ?: "Ismsiz mijoz"
    val ours = t.lastFrom == "ADMIN"
    val count = t.unanswered ?: if (t.waiting) 1 else 0
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(start = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Initial(name, 50.dp, strong = !done)
        Column(Modifier.weight(1f)) {
            Column(Modifier.padding(end = 14.dp, top = 10.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(marked(name, query), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    if (ours && !done) Icon(
                        if (t.seen == true) DsIcons.Read else DsIcons.Sent, contentDescription = if (t.seen == true) "Öqildi" else "Yuborildi",
                        tint = OkColor, modifier = Modifier.size(17.dp),
                    )
                    Text(listTime(t.lastAt), style = MaterialTheme.typography.labelMedium.merge(AmountStyle), color = if (count > 0) colors.primary else colors.onSurfaceVariant, maxLines = 1)
                }
                Text(marked(aboutLine(t), query), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        marked((if (ours) "Siz: " else "") + t.lastText.replace('\n', ' '), query), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                        style = if (count > 0) MaterialTheme.typography.titleSmall else MaterialTheme.typography.bodyMedium, color = if (count > 0) colors.onSurface else colors.onSurfaceVariant,
                    )
                    if (count > 0) Box(Modifier.defaultMinSize(minWidth = 22.dp, minHeight = 22.dp).background(colors.primary, CircleShape).padding(horizontal = 6.dp), contentAlignment = Alignment.Center) {
                        Text(if (count > 99) "99+" else count.toString(), style = MaterialTheme.typography.labelSmall.merge(AmountStyle), color = colors.onPrimary)
                    }
                }
            }
            HorizontalDivider(color = colors.outline.copy(alpha = 0.5f))
        }
    }
}
