package com.dsdelivery.admin.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.ChatBubbleOutline
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.RefundDetailDto
import com.dsdelivery.admin.data.RefundRowDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.IconAction
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SearchField
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.launch

// Refunds. The restaurant agrees or refuses; the administrator sends the money in the bank, writes the reference, and the customer confirms it arrived.
// The app never moves money.

private fun actionText(action: String): String = when (action) {
    "REQUESTED" -> "sörov yuborildi"
    "APPROVED" -> "restoran qabul qildi"
    "REJECTED" -> "rad etildi"
    "SENT" -> "pul yuborildi deb belgilandi"
    "DISPUTED" -> "pul kelmadi, deb e’tiroz"
    "CONFIRMED" -> "pul kelgani tasdiqlandi"
    else -> action
}

private fun actorText(actor: String): String = when (actor) {
    "CUSTOMER" -> "mijoz"
    "RESTAURANT", "STAFF" -> "restoran"
    "ADMIN" -> "administrator"
    "SYSTEM" -> "tizim"
    else -> actor.lowercase()
}

/** What is being waited for when it is not the administrator's turn. */
private fun waitingText(status: String): String = when (status) {
    "REQUESTED" -> "Restoran hali javob bermadi"
    "SENT" -> "Mijozdan „Pul keldimi?“ deb söraldi"
    else -> ""
}

@Composable
internal fun RefundList(onOpen: (RefundRowDto) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf(app.cache.refunds) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf("") }
    var ask by remember { mutableStateOf<MoneyAsk?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.refunds()) {
                is ApiResult.Ok -> { data = r.data; app.cache.refunds = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(intervalMs = 10_000) { load() }

    fun matches(r: RefundRowDto, q: String): Boolean =
        q.isEmpty() || listOfNotNull(r.orderCode, r.restaurantName, r.reason, r.customerName).any { it.contains(q, ignoreCase = true) }
    val open = remember(data, filter) { data?.open.orEmpty().filter { matches(it, filter.trim()) } }
    val recent = remember(data, filter) { data?.recent.orEmpty().filter { matches(it, filter.trim()) } }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch { try { load(force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val d = data
            if (d == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
                return@LazyColumn
            }
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT) }
            if (d.open.size + d.recent.size > 4) item(contentType = "search") {
                SearchField(value = filter, onValueChange = { filter = it }, placeholder = "Qidiruv")
            }
            item(contentType = "header") { SectionHeader("Oçiq sörovlar") }
            if (open.isEmpty()) item(contentType = "empty") { EmptyState(title = if (d.open.isEmpty()) "Oçiq qaytariş sörovi yöq" else "Topilmadi", icon = Icons.Filled.CheckCircle) }
            items(open, key = { "open-${it.id}" }, contentType = { "refund" }) { r ->
                RefundCard(r, live = !offline, onSend = { ask = MoneyAsk.refund(r) }, onOpen = { onOpen(r) })
            }
            if (recent.isNotEmpty()) {
                item(contentType = "header") { SectionHeader("Yopilganlar (14 kun)") }
                item(contentType = "recent") {
                    GroupBlock(recent) { r ->
                        GroupRow(r.customerName ?: r.restaurantName, "#${r.orderCode} · ${stampOf(r.lastAt)}", onClick = { onOpen(r) }) {
                            AmountText(r.amountSom(), MaterialTheme.typography.titleSmall)
                            if (r.status == "CONFIRMED") StatusChip("Pul keldi", Tone.OK) else StatusChip("Rad etildi", Tone.NEUTRAL)
                        }
                    }
                }
            }
        }
    }

    MoneySheets(ask, onClose = { ask = null }, onChanged = { scope.launch { load(force = true) } }, onMessage = onMessage)
}

@Composable
private fun RefundCard(r: RefundRowDto, live: Boolean, onSend: () -> Unit, onOpen: () -> Unit) {
    AdminCard(onClick = onOpen, border = if (r.canSend) Tone.URGENT else null) {
        MoneyHead(Icons.AutoMirrored.Filled.Undo, if (r.canSend) Tone.URGENT else Tone.INFO, r.customerName ?: "Mijoz", "#${r.orderCode} · ${r.restaurantName}", r.amountSom())
        Stepper(refundDots(r.status, r.requestedAt, r.decidedAt, r.sentAt, r.confirmedAt), onTint = false, modifier = Modifier)
        ActionRow {
            if (r.canSend) PrimaryButton(if (r.status == "DISPUTED") "Qayta yubordim" else "Qaytardim", onSend, Modifier.weight(1f), enabled = live)
            else Text(waitingText(r.status), style = MaterialTheme.typography.titleSmall, color = WarnColor, modifier = Modifier.weight(1f))
            if (r.status == "REQUESTED") CallAction(r.restaurantPhone, "Restoranga qönğiroq") else CallAction(r.customerPhone, "Mijozga qönğiroq")
            DetailAction(onOpen)
        }
    }
}

/** One refund: how much and where it stands, what to do now, why, and everything that happened. */
@Composable
internal fun RefundScreen(id: String, onGone: () -> Unit, onChat: (ChatTarget) -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var detail by remember(id) { mutableStateOf<RefundDetailDto?>(null) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val gate = remember(id) { LoadGate() }
    var busy by remember { mutableStateOf(false) }
    var confirming by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<MoneyAsk?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.refund(id)) {
                is ApiResult.Ok -> { detail = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                is ApiResult.Failed -> if (r.code == 404) { onMessage("Topilmadi."); onGone() } else offline = true
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(id, intervalMs = 8_000) { load() }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch { try { load(force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val d = detail
            if (d == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
                return@LazyColumn
            }
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT) }
            val som = d.approvedSom ?: d.paidSom
            item(contentType = "summary") {
                AdminCard {
                    Text("${d.customerName ?: "Mijoz"}: qaytariş", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AmountText(som, MaterialTheme.typography.displaySmall, Modifier.weight(1f), color = if (d.canSend) UrgentColor else MaterialTheme.colorScheme.onSurface)
                        CopySomAction(som, onMessage)
                    }
                    Stepper(refundDots(d.status, d.requestedAt, d.decidedAt, d.sentAt, d.confirmedAt), onTint = false, modifier = Modifier)
                }
            }
            if (d.canSend) {
                item(contentType = "header") { SectionHeader("Nima qiliş kerak") }
                item(contentType = "todo") {
                    AdminCard(border = Tone.URGENT) {
                        if (d.status == "DISPUTED") Notice("Mijoz „pul kelmadi“ dedi. Avval bankdan oldingi ötkazmani tekşiring.", Tone.URGENT)
                        Todo(1, "Mijozdan karta raqamini oling", d.customerPhone ?: "telefon raqami yöq") {
                            CallAction(d.customerPhone, "Mijozga qönğiroq")
                            ChatAction(d, onChat)
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                        Todo(
                            2, "Bankda ${somText(som)} ötkazing",
                            if (d.byPlatform) "Pul platforma kartasida, uni siz yuborasiz" else "Pul restoranda edi: siz yuborasiz, summa restorandan uşlab qolinadi",
                        )
                        HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                        Todo(3, "Kvitansiya raqamini yozing", "Keyin mijozdan pul kelgani söraladi")
                        PrimaryButton(if (d.status == "DISPUTED") "Qayta yubordim" else "Qaytardim", { ask = MoneyAsk.refund(d) }, enabled = !busy && !offline)
                    }
                }
            } else if (d.status == "REQUESTED") item(contentType = "todo") {
                AdminCard {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${waitingText(d.status)}. Rozi bölsa, pulni siz yuborasiz.", style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                        CallAction(d.restaurantPhone, "Restoranga qönğiroq")
                    }
                }
            }
            if (d.canConfirm) item(contentType = "confirm") {
                AdminCard {
                    Text("Mijoz özi tasdiqlamasa", style = MaterialTheme.typography.titleSmall)
                    GreyNote("Pul yetib borganini mijoz bilan gaplaşib tekşiring, keyin yozma izoh bilan yoping.")
                    ActionRow {
                        SecondaryButton("Izoh bilan tasdiqlaş", { confirming = true }, Modifier.weight(1f), enabled = !busy && !offline)
                        if (!d.canSend) { CallAction(d.customerPhone, "Mijozga qönğiroq"); ChatAction(d, onChat) }
                    }
                }
            }
            item(contentType = "header") { SectionHeader("Sabab") }
            item(contentType = "reason") {
                AdminCard {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text(d.reason ?: "Sabab yozilmagan", style = MaterialTheme.typography.titleSmall)
                            GreyNote("#${d.orderCode} · ${d.restaurantName} · tölangan ${somText(d.paidSom)}")
                            if (d.rejectReason != null) GreyNote("Restoran rad etdi: ${d.rejectReason}")
                            if (d.confirmNote != null) GreyNote("Izoh (${actorText(d.confirmedByType ?: "")}): ${d.confirmNote}")
                        }
                        if (d.status != "REQUESTED") CallAction(d.restaurantPhone, "Restoranga qönğiroq")
                    }
                }
            }
            if (d.events.isNotEmpty()) {
                item(contentType = "header") { SectionHeader("Tarix") }
                item(contentType = "events") {
                    AdminCard {
                        d.events.forEach { e ->
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text(stampOf(e.at), style = MaterialTheme.typography.bodySmall.merge(AmountStyle), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(76.dp))
                                Text("${actorText(e.actor)}: ${actionText(e.action)}", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
        }
    }

    MoneySheets(ask, onClose = { ask = null }, onChanged = { scope.launch { load(force = true) } }, onMessage = onMessage)
    if (confirming) NoteDialog(
        title = "Qaytarişni tasdiqlaş",
        hint = "Nima tekşirilganini yozing: bank köçirmasi, mijoz bilan telefon orqali gaplaşuv va hokazo.",
        busy = busy, onDismiss = { confirming = false },
        onSubmit = { note ->
            busy = true
            scope.launch {
                val res = unwrap(app.repository.confirmRefund(id, note), onMessage)
                busy = false
                confirming = false
                if (res != null) onMessage("Qaytariş tasdiqlandi.")
                load(force = true) // a refusal (CHANGED) also means someone else moved it on: show the current state
            }
        },
    )
}

@Composable
private fun ChatAction(d: RefundDetailDto, onChat: (ChatTarget) -> Unit) = IconAction(
    Icons.Filled.ChatBubbleOutline, "Mijozga yoziş",
    { onChat(ChatTarget(d.orderCode, d.customerName ?: "Ismsiz mijoz", d.restaurantName, d.customerOnTelegram, d.openTicketId)) },
)

/** A numbered step of "what to do now". */
@Composable
private fun Todo(n: Int, title: String, hint: String, actions: @Composable RowScope.() -> Unit = {}) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.size(28.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape), contentAlignment = Alignment.Center) {
            Text(n.toString(), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onPrimaryContainer)
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            GreyNote(hint)
        }
        actions()
    }
}
