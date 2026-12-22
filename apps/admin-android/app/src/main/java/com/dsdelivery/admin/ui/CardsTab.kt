package com.dsdelivery.admin.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.CardDetailDto
import com.dsdelivery.admin.data.CardRowDto
import com.dsdelivery.admin.data.CardsResponse
import com.dsdelivery.admin.data.PoolCardDto
import com.dsdelivery.admin.data.PoolResponse
import com.dsdelivery.admin.data.PoolRestaurantDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.SearchField
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.SectionHeader
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.PrimaryButton as KitPrimaryButton
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private fun statusText(status: String): String = when (status) {
    "PENDING" -> "Tasdiq kutmoqda"
    "ACTIVE" -> "Faol"
    "DISABLED" -> "Öçirilgan"
    "REJECTED" -> "Rad etilgan"
    else -> status
}

private fun statusTone(status: String): Tone = when (status) {
    "PENDING" -> Tone.WARN
    "ACTIVE" -> Tone.OK
    "REJECTED" -> Tone.URGENT
    else -> Tone.NEUTRAL
}

/**
 * "Kartalar": approve new cards (the full number is shown here and only here, while a card waits), watch the platform card pool's
 * 30-day turnover, add a platform card, and choose which restaurants are paid on the platform's own cards.
 * Real payments stay off by default; nothing here opens them. [addOpen] = the "+" of the top bar was pressed.
 */
@Composable
internal fun CardsTab(addOpen: Boolean, onAddClose: () -> Unit, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var cards by remember { mutableStateOf(app.cache.cards) }
    var pool by remember { mutableStateOf(app.cache.pool) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf("") }
    var detail by remember { mutableStateOf<CardDetailDto?>(null) }
    var opening by remember { mutableStateOf<String?>(null) }
    var collect by remember { mutableStateOf<Pair<PoolRestaurantDto, Boolean>?>(null) }
    var saving by remember { mutableStateOf(false) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            val (c, p) = coroutineScope {
                val cDef = async { app.repository.cards() }
                val pDef = async { app.repository.pool() }
                cDef.await() to pDef.await()
            }
            if (c is ApiResult.Unauthorized || p is ApiResult.Unauthorized) app.watcher.signOutLocally()
            if (c is ApiResult.Ok) { cards = c.data; app.cache.cards = c.data }
            if (p is ApiResult.Ok) { pool = p.data; app.cache.pool = p.data }
            offline = c !is ApiResult.Ok || p !is ApiResult.Ok
        }
    }

    LifecyclePollEffect(intervalMs = 30_000) { load() }

    val pendingCards = remember(cards) { cards?.cards?.filter { it.status == "PENDING" }.orEmpty() }
    val filteredPoolRestaurants = remember(pool, filter) {
        val q = filter.trim()
        val list = pool?.restaurants.orEmpty()
        if (q.isEmpty()) list else list.filter { it.name.contains(q, ignoreCase = true) || it.slug.contains(q, ignoreCase = true) }
    }
    val otherCards = remember(cards, filter) {
        val q = filter.trim()
        cards?.cards?.filter { it.status != "PENDING" && !it.platform }
            ?.filter { q.isEmpty() || it.restaurant.contains(q, ignoreCase = true) || it.last4.contains(q) }
            .orEmpty()
    }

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
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.URGENT) }
            val cs = cards
            val ps = pool
            if (cs == null || ps == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            } else {
                if (ps.restaurants.size + cs.cards.size > 6) {
                    item(contentType = "search") {
                        SearchField(value = filter, onValueChange = { filter = it }, placeholder = "Qidiruv")
                    }
                }
                if (pendingCards.isNotEmpty()) item(contentType = "header") { SectionHeader("Tasdiq kutyapti (${pendingCards.size})") }
                items(pendingCards, key = { "pend-${it.id}" }, contentType = { "pending_card" }) { c ->
                    PendingRow(c, busy = opening == c.id) {
                        if (opening != null || saving) return@PendingRow
                        opening = c.id
                        scope.launch {
                            unwrap(app.repository.cardDetail(c.id), onMessage)?.let { detail = it }
                            opening = null
                        }
                    }
                }

                item(contentType = "header") {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        SectionHeader("Platforma kartalari")
                        Text(
                            if (ps.capSom == 0L) "Çegara yöq (çeklanmagan)." else "Har bir karta uçun ${ps.days} kunda ${somText(ps.capSom)} çegara. 90% dan oşganda yangi tölovlar boşqa kartaga ötadi.",
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (ps.cards.isEmpty()) item(contentType = "empty") { GreyNote("Platforma kartasi yöq. Tepadagi + tugmasi bilan qöşing.") }
                items(ps.cards, key = { "pool-${it.id}" }, contentType = { "pool_card" }) { PoolCardRow(it, ps.days) }

                item(contentType = "header") {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        SectionHeader("Pul qayerga tuşadi")
                        Text(
                            "Yoqilgan restoranning mijoz tölovlari platforma kartalariga tuşadi, öçirilgan bölsa restoranning öz kartalariga.",
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (filteredPoolRestaurants.isNotEmpty()) item(contentType = "pool_rest") {
                    GroupBlock(filteredPoolRestaurants) { r ->
                        GroupRow(r.name, if (r.collectsToPlatform) "Platforma kartalariga" else "Restoranning öz kartalariga") {
                            Switch(checked = r.collectsToPlatform, enabled = !saving, onCheckedChange = { collect = r to it })
                        }
                    }
                }

                item(contentType = "header") { SectionHeader("Restoran kartalari") }
                if (otherCards.isEmpty()) item(contentType = "empty") { Text("Restoran kartalari yöq.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                if (otherCards.isNotEmpty()) item(contentType = "rest_card") {
                    GroupBlock(otherCards) { c -> GroupRow(c.restaurant, "***${c.last4}") { StatusChip(statusText(c.status), statusTone(c.status)) } }
                }
            }
        }
    }

    detail?.let { d ->
        CardDecisionDialog(
            card = d, busy = saving, onDismiss = { detail = null },
            onDecide = { approve ->
                saving = true
                scope.launch {
                    val r = unwrap(app.repository.decideCard(d.id, approve), onMessage)
                    saving = false
                    if (r != null) {
                        detail = null
                        onMessage(if (approve) "Karta ***${r.last4} tasdiqlandi. Endi mijozlarga beriladi." else "Karta ***${r.last4} rad etildi.")
                        load(force = true)
                    } else load(force = true) // most likely somebody decided first: show the current state
                }
            },
        )
    }

    if (addOpen) {
        AddPlatformCardDialog(
            busy = saving, onDismiss = onAddClose,
            onSubmit = { number, holder ->
                saving = true
                scope.launch {
                    val r = unwrap(app.repository.addPlatformCard(number, holder), onMessage)
                    saving = false
                    if (r != null) {
                        onAddClose()
                        onMessage("Karta ***${r.last4} qöşildi. Tepadagi „Tasdiq kutyapti“ röyxatida tasdiqlang.")
                        load(force = true)
                    }
                }
            },
        )
    }

    collect?.let { (r, on) ->
        AlertDialog(
            onDismissRequest = { if (!saving) collect = null },
            title = { Text(if (on) "${r.name}: platforma kartalariga ötkazasizmi?" else "${r.name}: öz kartalariga qaytarasizmi?") },
            text = {
                Text(
                    if (on) "Bu restoranning mijoz tölovlari platforma kartalariga tuşadi. Restoranga pul alohida ötkaziladi. Hozir tölanmagan karta tölovi bölsa, ötkazib bölmaydi."
                    else "Bu restoranning mijoz tölovlari yana restoranning öz kartalariga tuşadi.",
                )
            },
            confirmButton = {
                TextButton(enabled = !saving, onClick = {
                    saving = true
                    scope.launch {
                        val res = unwrap(app.repository.collect(r.slug, on), onMessage)
                        saving = false
                        collect = null
                        if (res != null) onMessage(if (res.result == "UNCHANGED") "${res.name}: özgarmadi (allaqaçon şunday)." else if (on) "${res.name}: endi pul platforma kartalariga tuşadi." else "${res.name}: endi pul restoranning öz kartalariga tuşadi.")
                        load(force = true)
                    }
                }) { Text("Ha") }
            },
            dismissButton = { TextButton(enabled = !saving, onClick = { collect = null }) { Text("Yöq") } },
        )
    }
}

@Composable
private fun PendingRow(c: CardRowDto, busy: Boolean, onOpen: () -> Unit) {
    AdminCard(border = Tone.WARN) {
        MoneyHead(Icons.Filled.CreditCard, Tone.WARN, if (c.platform) "Platforma kartasi" else c.restaurant, "Yangi karta ***${c.last4}", som = null)
        ActionRow {
            KitPrimaryButton("Tekşiriş", onOpen, Modifier.weight(1f), loading = busy)
            CallAction(c.restaurantPhone, "Restoranga qönğiroq")
        }
    }
}

@Composable
private fun PoolCardRow(c: PoolCardDto, days: Int) {
    val color = when (c.level) { "HIGH" -> UrgentColor; "MID" -> WarnColor; else -> OkColor }
    AdminCard {
        MoneyHead(
            Icons.Filled.CreditCard, Tone.INFO, "***${c.last4}", c.holderName ?: "Mijozlar puli şu yerga tuşadi", som = null,
            trailing = { StatusChip(statusText(c.status), statusTone(c.status)) },
        )
        if (c.percent != null) {
            LinearProgressIndicator(progress = { (c.percent / 100f).coerceIn(0f, 1f) }, color = color, trackColor = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth().height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                GreyNote("$days kunda ${somText(c.turnoverSom)} tuşdi", Modifier.weight(1f))
                Text("${c.percent}%", color = color, style = MaterialTheme.typography.labelLarge.merge(AmountStyle))
            }
        } else {
            Text("Aylanma: ${somText(c.turnoverSom)}", style = MaterialTheme.typography.bodyMedium.merge(AmountStyle))
        }
    }
}

/** The full card number is on screen only here. Approval is two deliberate taps: customers' money goes to this card. */
@Composable
private fun CardDecisionDialog(card: CardDetailDto, busy: Boolean, onDismiss: () -> Unit, onDecide: (approve: Boolean) -> Unit) {
    val context = LocalContext.current
    var confirming by remember { mutableStateOf(false) }
    val phone = card.restaurant?.phone?.takeIf { dialable(it).isNotEmpty() }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Yangi tölov kartasi") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(card.restaurant?.let { "Restoran: ${it.name}" } ?: "Platforma kartasi (administrator qöşdi)", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
                Text(card.number ?: "•••• •••• •••• ${card.last4}", fontFamily = FontFamily.Monospace, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                card.holderName?.let { Text("Karta egasi: $it", style = MaterialTheme.typography.bodyLarge) }
                Notice(
                    if (card.restaurant != null) "Mijozlarning puli şu kartaga tuşadi. Restoran egasiga qönğiroq qilib, karta aynan restoranniki ekanini tasdiqlang. Işonçingiz komil bölmasa rad eting."
                    else "Mijozlarning puli şu kartaga tuşadi. Raqam va egasining ismi özingiz yozganiga mosligini tekşiring. Notöğri bölsa rad eting.",
                    Tone.WARN,
                )
                if (phone != null) {
                    SecondaryButton(
                        "${card.restaurant.name}ga qönğiroq",
                        onClick = { runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${dialable(phone)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } },
                        icon = Icons.Filled.Call,
                    )
                }
                if (confirming) Text("Aniq tasdiqlaysizmi? Bundan keyin mijozlar şu kartaga tölaydi.", color = UrgentColor, fontWeight = FontWeight.SemiBold)
            }
        },
        confirmButton = {
            if (confirming) TextButton(enabled = !busy, onClick = { onDecide(true) }) { Text("Ha, aniq tasdiqlayman") }
            else TextButton(enabled = !busy, onClick = { confirming = true }) { Text("Tasdiqlaş") }
        },
        dismissButton = {
            Row {
                if (confirming) TextButton(enabled = !busy, onClick = { confirming = false }) { Text("Orqaga") }
                else TextButton(enabled = !busy, onClick = { onDecide(false) }) { Text("Rad etiş", color = UrgentColor) }
                TextButton(enabled = !busy, onClick = onDismiss) { Text("Yopiş") }
            }
        },
    )
}

@Composable
private fun AddPlatformCardDialog(busy: Boolean, onDismiss: () -> Unit, onSubmit: (number: String, holder: String) -> Unit) {
    var number by remember { mutableStateOf("") }
    var holder by remember { mutableStateOf("") }
    val digits = number.filter { it.isDigit() }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Platforma kartasini qöşiş") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = number, onValueChange = { v -> if (v.count { it.isDigit() } <= 16 && v.all { it.isDigit() || it == ' ' }) number = v },
                    label = { Text("Karta raqami (16 xona)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = holder, onValueChange = { if (it.length <= 40) holder = it },
                    label = { Text("Karta egasining ismi") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Karta darhol işlatilmaydi: u „Tasdiq kutyapti“ röyxatiga tuşadi va siz uni alohida tasdiqlaysiz.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = { TextButton(enabled = !busy && digits.length == 16 && holder.trim().length >= 3, onClick = { onSubmit(digits, holder) }) { Text("Qöşiş") } },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}
