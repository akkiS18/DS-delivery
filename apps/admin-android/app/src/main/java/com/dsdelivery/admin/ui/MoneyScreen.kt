package com.dsdelivery.admin.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.DeliveryDining
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.HourglassEmpty
import androidx.compose.material.icons.filled.NorthEast
import androidx.compose.material.icons.filled.SouthWest
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.ReviewDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.ListRow
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import com.dsdelivery.admin.ui.kit.SwipeTabStrip
import com.dsdelivery.admin.ui.kit.toneColors
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

// "Pul" (owner decision 2026-12-12): four tabs on top, cards below, swiped sideways like the chat folders of Telegram.
// Everything used rarely is a list on the last tab; those screens open over the tabs with a back arrow in the top bar.

/** Where the administrator is inside "Pul". Kept in MainScreen, because the top bar shows the opened screen's name and its call button. */
@Stable
class MoneyNav(tab: MoneyTab = MoneyTab.FIRST, stack: List<MoneyRoute> = emptyList()) {
    var tab by mutableStateOf(tab)
    var stack by mutableStateOf(stack)
        private set
    /** The "+" of the cards screen was pressed. */
    var addingCard by mutableStateOf(false)
    val top: MoneyRoute? get() = stack.lastOrNull()

    fun open(route: MoneyRoute) { if (top != route) stack = stack + route }
    fun back() { addingCard = false; stack = stack.dropLast(1) }
    fun home() { addingCard = false; stack = emptyList() }
    fun go(target: MoneyTarget) { home(); tab = target.tab; target.page?.let { open(MoneyRoute(it)) } }

    companion object {
        val Saver = listSaver<MoneyNav, String>(
            save = { n -> listOf(n.tab.name) + n.stack.flatMap { it.flat() } },
            restore = { s -> MoneyNav(MoneyTab.values().find { it.name == s.first() } ?: MoneyTab.FIRST, MoneyRoute.unflat(s.drop(1))) },
        )
    }
}

@Composable
fun rememberMoneyNav(): MoneyNav = rememberSaveable(saver = MoneyNav.Saver) { MoneyNav() }

/** [cardWaiting] = a restaurant's new card waits for approval (known from Diqqat, so the list needs no extra request). */
@Composable
fun MoneyScreen(nav: MoneyNav, cardWaiting: Boolean, onChat: (ChatTarget) -> Unit, onMessage: (String) -> Unit) {
    BackHandler(enabled = nav.top != null) { nav.back() }
    val route = nav.top
    when (route?.page) {
        null -> MoneyTabs(nav, cardWaiting, onMessage)
        MoneyPage.HISTORY -> PayoutHistory(onOpen = { nav.open(MoneyRoute.payout(it)) })
        MoneyPage.PAYOUT -> PayoutDayScreen(date = route.date, restaurantId = route.id, onMessage = onMessage)
        MoneyPage.REFUNDS -> RefundList(onOpen = { nav.open(MoneyRoute.refund(it)) }, onMessage = onMessage)
        MoneyPage.REFUND -> RefundScreen(id = route.id, onGone = { nav.back() }, onChat = onChat, onMessage = onMessage)
        MoneyPage.COMMISSION -> CommissionPane(onMessage)
        MoneyPage.CARDS -> CardsTab(addOpen = nav.addingCard, onAddClose = { nav.addingCard = false }, onMessage = onMessage)
        MoneyPage.COURIERS -> CourierMoneySection(onMessage)
    }
}

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MoneyTabs(nav: MoneyNav, cardWaiting: Boolean, onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val scope = rememberCoroutineScope()
    var money by remember { mutableStateOf(app.cache.money) }
    var payouts by remember { mutableStateOf(app.cache.payouts) }
    var refunds by remember { mutableStateOf(app.cache.refunds) }
    var statements by remember { mutableStateOf(app.cache.commission) }
    var offline by remember { mutableStateOf(false) }
    var loadedAt by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<MoneyAsk?>(null) }
    val gate = remember { LoadGate() }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            coroutineScope {
                val mCall = async { app.repository.money() }
                val pCall = async { app.repository.payouts(PAYOUT_DAYS) }
                val rCall = async { app.repository.refunds() }
                val cCall = async { app.repository.commission() }
                val m = mCall.await()
                val p = pCall.await()
                val r = rCall.await()
                val c = cCall.await()
                val all = listOf(m, p, r, c)
                if (all.any { it is ApiResult.Unauthorized }) app.watcher.signOutLocally()
                if (m is ApiResult.Ok) { money = m.data; app.cache.money = m.data }
                if (p is ApiResult.Ok) { payouts = p.data; app.cache.payouts = p.data }
                if (r is ApiResult.Ok) { refunds = r.data; app.cache.refunds = r.data }
                if (c is ApiResult.Ok) { statements = c.data.statements; app.cache.commission = c.data.statements }
                offline = all.any { it !is ApiResult.Ok }
                if (!offline) loadedAt = CLOCK.format(LocalTime.now())
            }
        }
    }
    fun reload() { scope.launch { load(force = true) } }

    LifecyclePollEffect(intervalMs = 20_000) { load() }

    val home = remember(money, payouts, refunds, statements) { moneyHome(money, payouts, refunds, statements) }
    val pager = rememberPagerState(initialPage = nav.tab.ordinal) { MoneyTab.values().size }
    // A link from another screen (Diqqat, a notification) moves the pager; a swipe or a tap is remembered for the way back.
    LaunchedEffect(nav.tab) { if (pager.settledPage != nav.tab.ordinal) pager.animateScrollToPage(nav.tab.ordinal) }
    LaunchedEffect(pager) { snapshotFlow { pager.settledPage }.collect { nav.tab = MoneyTab.values()[it] } }
    fun show(tab: MoneyTab) { scope.launch { pager.animateScrollToPage(tab.ordinal) } }

    Column(Modifier.fillMaxSize()) {
        SwipeTabStrip(
            pager,
            MoneyTab.values().map { t ->
                t.label to when (t) {
                    MoneyTab.FIRST -> home.firstCount
                    MoneyTab.TO_PAY -> home.toPay.size
                    MoneyTab.TO_GET -> home.toGet.size
                    MoneyTab.MORE -> 0
                }
            },
            onSelect = { show(MoneyTab.values()[it]) },
        )
        PullRefresh(
            onRefresh = {
                if (!refreshing) {
                    refreshing = true
                    scope.launch { try { load(force = true) } finally { refreshing = false } }
                }
            },
            refreshing = refreshing,
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            HorizontalPager(state = pager, modifier = Modifier.fillMaxSize(), beyondBoundsPageCount = 1, key = { it }, verticalAlignment = Alignment.Top) { i ->
                val tab = MoneyTab.values()[i]
                val ready = when (tab) {
                    MoneyTab.FIRST -> money != null && payouts != null && refunds != null && statements != null
                    MoneyTab.TO_PAY -> payouts != null
                    MoneyTab.TO_GET -> statements != null
                    MoneyTab.MORE -> true
                }
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (tab != MoneyTab.MORE && ready && offline) item(key = "offline", contentType = "notice") {
                        Notice(loadedAt?.let { "Ulaniş yöq. Raqamlar $it dagi holat." } ?: "Ulaniş yöq. Raqamlar eskirgan bölişi mumkin.", Tone.URGENT)
                    }
                    if (!ready) item(key = "wait", contentType = "placeholder") { ListPlaceholder(offline) { reload() } }
                    else when (tab) {
                        MoneyTab.FIRST -> firstPage(
                            home, live = !offline, onTab = { show(it) }, onAsk = { ask = it }, onRoute = { nav.open(it) },
                            onReview = { r -> ask = MoneyAsk.Review(r, money?.actions.orEmpty()) },
                        )
                        MoneyTab.TO_PAY -> toPayPage(home, live = !offline, onAsk = { ask = it }, onRoute = { nav.open(it) }, onMessage = onMessage)
                        MoneyTab.TO_GET -> toGetPage(home, live = !offline, onAsk = { ask = it })
                        MoneyTab.MORE -> item(key = "more") { MorePage(refunds?.open?.size ?: 0, cardWaiting) { nav.open(MoneyRoute(it)) } }
                    }
                }
            }
        }
    }

    MoneySheets(ask, onClose = { ask = null }, onChanged = { reload() }, onMessage = onMessage)
}

// ---- Avval şular ----

private fun LazyListScope.firstPage(
    home: MoneyHome, live: Boolean, onTab: (MoneyTab) -> Unit, onAsk: (MoneyAsk) -> Unit, onReview: (ReviewDto) -> Unit, onRoute: (MoneyRoute) -> Unit,
) {
    item(key = "tiles", contentType = "tiles") {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FlowTile(Icons.Filled.NorthEast, "Siz berasiz", home.giveSom, if (home.giveCount > 0) "${home.giveCount} ta ötkazma" else "Ötkazma yöq", Tone.URGENT, Modifier.weight(1f)) { onTab(MoneyTab.TO_PAY) }
            FlowTile(Icons.Filled.SouthWest, "Sizga berişadi", home.getSom, if (home.toGet.isNotEmpty()) "${home.toGet.size} ta restoran" else "Qarz yöq", Tone.OK, Modifier.weight(1f)) { onTab(MoneyTab.TO_GET) }
        }
    }
    itemsIndexed(home.stale, key = { i, s -> "stale-$i-${s.orderCode}-${s.matchedAt}" }, contentType = { _, _ -> "card" }) { _, s ->
        val context = LocalContext.current
        val phone = s.restaurantPhone?.takeIf { dialable(it).isNotEmpty() }
        MoneyCard(
            Icons.Filled.HourglassEmpty, Tone.URGENT, s.restaurantName, "#${s.orderCode ?: "?"} · ${clockOf(s.matchedAt) ?: ""} dan beri", s.amountSom, urgent = true,
            note = "Mijoz tölagan, restoran hali tasdiqlamagan: taom pişirilmayapti.",
        ) {
            if (phone != null) PrimaryButton("Restoranga qönğiroq", { dial(context, phone) }, Modifier.weight(1f), icon = Icons.Filled.Call)
        }
    }
    items(home.refunds, key = { "refund-${it.id}" }, contentType = { "card" }) { r ->
        val again = r.status == "DISPUTED"
        MoneyCard(
            Icons.AutoMirrored.Filled.Undo, Tone.URGENT, if (again) "Mijoz: pul kelmadi" else "Mijozga qaytariş", "${r.customerName ?: r.restaurantName} · #${r.orderCode}", r.amountSom(), urgent = true,
        ) {
            PrimaryButton(if (again) "Qayta yubordim" else "Qaytardim", { onAsk(MoneyAsk.refund(r)) }, Modifier.weight(1f), enabled = live)
            CallAction(r.customerPhone, "Mijozga qönğiroq")
            DetailAction { onRoute(MoneyRoute.refund(r)) }
        }
    }
    items(home.reviews, key = { "review-${it.id}" }, contentType = { "card" }) { r ->
        MoneyCard(Icons.AutoMirrored.Filled.HelpOutline, Tone.WARN, "Noma’lum pul", reviewPlace(r), r.amountSom) {
            PrimaryButton(if (r.candidates.isNullOrEmpty()) "Aniqlaş" else "Buyurtmaga boğlaş", { onReview(r) }, Modifier.weight(1f), enabled = live)
        }
    }
    items(home.changed, key = { "changed-${it.date}-${it.row.restaurantId}" }, contentType = { "card" }) { p ->
        val paid = p.row.paid?.amountSom ?: 0
        MoneyCard(
            Icons.Filled.Storefront, Tone.WARN, p.row.name, "${dayShort(p.date)} · berilgan: ${somText(paid)}", p.row.payableSom,
            warning = "Ötkazilgandan keyin summa özgardi: ${paidDifference(paid, p.row.payableSom)}.",
        ) {
            SecondaryButton("Köriş", { onRoute(MoneyRoute.payout(p)) }, Modifier.weight(1f))
            CallAction(p.row.phone, "Restoranga qönğiroq")
        }
    }
    if (home.firstCount == 0) item(key = "none", contentType = "empty") {
        AdminCard {
            EmptyState(
                "Şoşilinç iş yöq", icon = Icons.Filled.CheckCircle,
                hint = if (home.toPay.isEmpty() && home.toGet.isEmpty()) "Yangi pul yoki qarz paydo bölsa, şu yerda çiqadi." else "Ötkazmalar va qarzlar yonidagi tablarda.",
            )
        }
    }
}

@Composable
private fun FlowTile(icon: ImageVector, label: String, som: Long, hint: String, tone: Tone, modifier: Modifier, onClick: () -> Unit) {
    val grey = MaterialTheme.colorScheme.onSurfaceVariant
    val color = if (som > 0) toneColors(tone).first else grey
    Surface(onClick = onClick, modifier = modifier, shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(16.dp))
                Text(label, style = MaterialTheme.typography.labelMedium, color = grey, maxLines = 1)
            }
            AmountText(som, MaterialTheme.typography.titleLarge, color = color)
            Text(hint, style = MaterialTheme.typography.labelSmall, color = grey, maxLines = 1)
        }
    }
}

// ---- Siz ötkazasiz / Sizga ötkazadi ----

private fun LazyListScope.totalLine(label: String, som: Long, green: Boolean) = item(key = "total", contentType = "total") {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        AmountText(som, MaterialTheme.typography.titleLarge, color = if (green) OkColor else MaterialTheme.colorScheme.onSurface)
    }
}

private fun LazyListScope.toPayPage(home: MoneyHome, live: Boolean, onAsk: (MoneyAsk) -> Unit, onRoute: (MoneyRoute) -> Unit, onMessage: (String) -> Unit) {
    if (home.toPay.isEmpty()) {
        item(key = "none", contentType = "empty") {
            AdminCard { EmptyState("Ötkaziladigan pul yöq", hint = "Platforma kartasiga tölangan buyurtma yetkazilsa, restoran uluşi şu yerda çiqadi.", icon = Icons.Filled.CheckCircle) }
        }
        return
    }
    totalLine("Jami ötkazasiz", home.payoutsSom, green = false)
    items(home.toPay, key = { "pay-${it.date}-${it.row.restaurantId}" }, contentType = { "card" }) { p ->
        MoneyCard(
            Icons.Filled.Storefront, Tone.INFO, p.row.name, "${dayShort(p.date)} · ${p.row.orders} ta buyurtma", p.row.payableSom,
            warning = if (p.row.withOpenTicket > 0) "${p.row.withOpenTicket} ta buyurtmada oçiq murojaat bor, avval tekşiring." else null,
            extra = { PayoutCardLine(p.row.payoutCard, live, canChange = false, onAttach = { onAsk(MoneyAsk.PayoutCard(p.row.restaurantId, p.row.name, p.row.payoutCard)) }, onMessage = onMessage) },
        ) {
            PrimaryButton("Ötkazdim", { onAsk(MoneyAsk.pay(p)) }, Modifier.weight(1f), enabled = live)
            DetailAction { onRoute(MoneyRoute.payout(p)) }
        }
    }
}

private fun LazyListScope.toGetPage(home: MoneyHome, live: Boolean, onAsk: (MoneyAsk) -> Unit) {
    if (home.toGet.isEmpty()) {
        item(key = "none", contentType = "empty") {
            AdminCard { EmptyState("Hozir qarzdor restoran yöq", hint = "Hafta duşanbada yopiladi, komissiya şundan keyin bu yerga çiqadi.", icon = Icons.Filled.CheckCircle) }
        }
        return
    }
    totalLine("Jami sizga keladi", home.getSom, green = true)
    items(home.toGet, key = { "get-${it.restaurantId}" }, contentType = { "card" }) { s ->
        MoneyCard(Icons.Filled.SouthWest, Tone.OK, s.name, "Komissiya · ${s.due.count} ta buyurtma", s.due.amountSom) {
            PrimaryButton("Pul keldi", { onAsk(MoneyAsk.Settle(s)) }, Modifier.weight(1f), enabled = live)
            CallAction(s.phone, "Restoranga qönğiroq")
        }
    }
}

// ---- Yana ----

private data class MoreLink(val page: MoneyPage, val icon: ImageVector, val hint: String, val alert: Boolean = false)

@Composable
private fun MorePage(openRefunds: Int, cardWaiting: Boolean, onOpen: (MoneyPage) -> Unit) {
    val links = listOf(
        MoreLink(MoneyPage.HISTORY, Icons.Filled.History, "Qaysi kuni kimga qança berilgan"),
        MoreLink(MoneyPage.REFUNDS, Icons.AutoMirrored.Filled.Undo, if (openRefunds > 0) "$openRefunds ta oçiq sörov" else "Oçiq sörov yöq"),
        MoreLink(MoneyPage.COMMISSION, Icons.Filled.Storefront, "Şu hafta va uşlab turilgan summalar"),
        MoreLink(MoneyPage.CARDS, Icons.Filled.CreditCard, if (cardWaiting) "Yangi karta tasdiq kutyapti" else "Platforma va restoran kartalari", alert = cardWaiting),
        MoreLink(MoneyPage.COURIERS, Icons.Filled.DeliveryDining, "Kuryerlar qarzi va ularga tölov"),
    )
    GroupBlock(links) { l ->
        ListRow(title = l.page.title, subtitle = l.hint, leading = l.icon, onClick = { onOpen(l.page) }, trailing = if (l.alert) ({ StatusChip("Kutyapti", Tone.WARN) }) else null)
    }
}
