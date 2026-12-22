package com.dsdelivery.admin.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.input.KeyboardType
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.RefundDetailDto
import com.dsdelivery.admin.data.RefundRowDto
import com.dsdelivery.admin.data.ReviewActionDto
import com.dsdelivery.admin.data.ReviewDto
import com.dsdelivery.admin.data.StatementDto
import com.dsdelivery.admin.ui.kit.ActionSheet
import com.dsdelivery.admin.ui.kit.FormField
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PickOption
import kotlinx.coroutines.launch

private const val NOTE_MIN = 10
private const val NOTE_MAX = 300

/** What a money button asks before anything is written. The app never moves money: every answer only records what was done in the bank. */
sealed interface MoneyAsk {
    data class Pay(val restaurantId: String, val date: String, val name: String, val som: Long, val cards: List<String>) : MoneyAsk
    data class Refund(val id: String, val number: Int, val orderCode: String, val customer: String?, val som: Long, val again: Boolean) : MoneyAsk
    data class Settle(val s: StatementDto) : MoneyAsk
    data class Review(val item: ReviewDto, val actions: List<ReviewActionDto>) : MoneyAsk
    /** Attach or replace the card this restaurant's money is sent to. */
    data class PayoutCard(val restaurantId: String, val name: String, val current: String?) : MoneyAsk

    companion object {
        fun pay(p: DayPayout) = Pay(p.row.restaurantId, p.date, p.row.name, p.row.payableSom, payCards(p.row.payoutCard, p.row.cardsLast4))
        fun refund(r: RefundRowDto) = Refund(r.id, r.number, r.orderCode, r.customerName, r.amountSom(), r.status == "DISPUTED")
        fun refund(r: RefundDetailDto) = Refund(r.id, r.number, r.orderCode, r.customerName, r.approvedSom ?: r.paidSom, r.status == "DISPUTED")
    }
}

/**
 * The question for [ask], or nothing. A server refusal other than a typing mistake means the numbers on screen are old: the sheet closes, the reason
 * is shown and [onChanged] reloads. Without a connection the sheet stays with what was typed.
 */
@Composable
fun MoneySheets(ask: MoneyAsk?, onClose: () -> Unit, onChanged: () -> Unit, onMessage: (String) -> Unit) {
    val repo = AdminApp.instance.repository
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember(ask) { mutableStateOf<String?>(null) }

    fun <T> send(call: suspend () -> ApiResult<T>, done: (T) -> String) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            val r = try { call() } finally { busy = false }
            when {
                r is ApiResult.Ok -> { onClose(); onChanged(); onMessage(done(r.data)) }
                r is ApiResult.Failed && !keepsSheetOpen(r.error) -> { onClose(); onChanged(); onMessage(failText(r)) }
                else -> unwrap(r) { error = it }
            }
        }
    }

    when (ask) {
        null -> Unit
        is MoneyAsk.Pay -> PaySheet(ask, busy, error, onClose) { note ->
            // the amount on THIS screen is sent along: if it moved meanwhile the server writes nothing and says so
            send({ repo.markPaid(ask.date, ask.restaurantId, ask.som, note) }) { "${ask.name}: ${somText(it.amountSom)} ötkazilgan deb belgilandi." }
        }
        is MoneyAsk.Refund -> RefundSheet(ask, busy, error, onClose) { ref -> send({ repo.sentRefund(ask.id, ref) }) { "Qaytariş belgilandi. Mijozdan pul kelgani söraladi." } }
        is MoneyAsk.Settle -> SettleSheet(ask.s, busy, error, onClose) { way ->
            send({ repo.settle(ask.s.restaurantId, ask.s.due.count, ask.s.due.amountSom, settleNote(way)) }) { "Hisob #${it.settlementNumber} qayd etildi: ${somText(it.amountSom)}." }
        }
        is MoneyAsk.PayoutCard -> PayoutCardSheet(ask, busy, error, onClose) { number ->
            send({ repo.setPayoutCard(ask.restaurantId, number) }) { "${ask.name}: karta ***${it.number.takeLast(4)} biriktirildi." }
        }
        is MoneyAsk.Review -> ReviewSheet(ask, busy, error, onClose, onLink = { orderId ->
            send({ repo.linkReview(ask.item.id, orderId) }) { "#${it.orderCode} tiklandi va restoranga yuborildi." }
        }) { action, note ->
            send({ repo.handleReview(ask.item.id, action, note) }) { if (it.result == "HANDLED") "Qaror va izoh saqlandi." else "Bu pul allaqaçon hal qilingan." }
        }
    }
}

@Composable
private fun PaySheet(a: MoneyAsk.Pay, busy: Boolean, error: String?, onClose: () -> Unit, onYes: (String) -> Unit) {
    var note by rememberSaveable(a.restaurantId, a.date) { mutableStateOf("") }
    ActionSheet(
        title = "${a.name}: ötkazdingizmi?", subtitle = listOfNotNull(dayTitle(a.date), cardsText(a.cards)).joinToString(" · "),
        confirmText = "Ha, ötkazdim", onConfirm = { onYes(note) }, onDismiss = onClose, busy = busy, error = error,
        amount = { AmountText(a.som, MaterialTheme.typography.displaySmall) },
    ) {
        Notice("Faqat bankda ötkazib bölgaç bosing: ilova pul ötkazmaydi, faqat belgilab qöyadi.", Tone.WARN)
        FormField(note, { if (it.length <= NOTE_MAX) note = it }, "Izoh (şart emas)", hint = "Masalan: Click, 21:10", enabled = !busy)
    }
}

@Composable
private fun RefundSheet(a: MoneyAsk.Refund, busy: Boolean, error: String?, onClose: () -> Unit, onYes: (String) -> Unit) {
    var reference by rememberSaveable(a.id) { mutableStateOf("") }
    ActionSheet(
        title = "${a.customer ?: "Mijoz"}: ${if (a.again) "qayta yubordingizmi?" else "qaytardingizmi?"}", subtitle = "Qaytariş #${a.number} · buyurtma #${a.orderCode}",
        confirmText = if (a.again) "Ha, yubordim" else "Ha, qaytardim", onConfirm = { onYes(reference) }, onDismiss = onClose,
        enabled = referenceOk(reference), busy = busy, error = error,
        amount = { AmountText(a.som, MaterialTheme.typography.displaySmall, color = UrgentColor) },
    ) {
        FormField(reference, { if (it.length <= 64) reference = it }, "Kvitansiya raqami", hint = "Bank ilovasidagi çekdan. Bitta raqam faqat bitta qaytariş uçun.", enabled = !busy)
        Notice("Avval bankda özingiz ötkazing. Keyin mijozdan „Pul keldimi?“ deb söraladi.", Tone.INFO)
    }
}

@Composable
private fun SettleSheet(s: StatementDto, busy: Boolean, error: String?, onClose: () -> Unit, onYes: (SettleWay) -> Unit) {
    var way by rememberSaveable(s.restaurantId) { mutableStateOf(SettleWay.CARD) }
    ActionSheet(
        title = "${s.name}: komissiya keldimi?", subtitle = "${s.due.count} ta buyurtma uçun, aynan şu summa",
        confirmText = "Ha, keldi", onConfirm = { onYes(way) }, onDismiss = onClose, busy = busy, error = error,
        amount = { AmountText(s.due.amountSom, MaterialTheme.typography.displaySmall, color = OkColor) },
    ) {
        Text("Qanday keldi?", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        SettleWay.values().forEach { w -> PickOption(w.label, way == w, { way = w }, enabled = !busy) }
        GreyNote("Izoh özi yoziladi: „${settleNote(way)}“.")
    }
}

private val REVIEW_LABELS = linkedMapOf(
    "ORDER_RESOLVED" to "Buyurtma uçun, özim hal qildim", "REFUNDED" to "Yuborgan odamga qaytardim", "NOT_OURS" to "Bizniki emas", "OTHER" to "Boşqa",
)

@Composable
private fun ReviewSheet(a: MoneyAsk.Review, busy: Boolean, error: String?, onClose: () -> Unit, onLink: (String) -> Unit, onYes: (String, String) -> Unit) {
    val orders = a.item.candidates.orEmpty()
    // Late money with exactly one order it fits: that order is offered first. With several, the administrator picks.
    var orderId by rememberSaveable(a.item.id) { mutableStateOf(orders.singleOrNull()?.orderId) }
    var action by rememberSaveable(a.item.id) { mutableStateOf<String?>(null) }
    val chosen = orders.firstOrNull { it.orderId == orderId }
    var note by rememberSaveable(a.item.id) { mutableStateOf("") }
    val order = REVIEW_LABELS.keys.toList()
    val options = remember(a) { a.actions.sortedBy { order.indexOf(it.action).let { i -> if (i < 0) order.size else i } } }
    ActionSheet(
        title = "Bu qanday pul?", subtitle = "${reviewPlace(a.item)}. ${a.item.reasonText}",
        confirmText = if (chosen != null) "Restoranga yuboriş" else "Saqlaş",
        onConfirm = { if (chosen != null) onLink(chosen.orderId) else action?.let { onYes(it, note) } }, onDismiss = onClose,
        enabled = chosen != null || (action != null && note.trim().length in NOTE_MIN..NOTE_MAX), busy = busy, error = error,
        amount = { AmountText(a.item.amountSom, MaterialTheme.typography.displaySmall, color = WarnColor) },
    ) {
        orders.forEach { o ->
            PickOption("#${o.orderCode} · ${o.restaurantName} · ${stampOf(o.createdAt)}", orderId == o.orderId, { orderId = o.orderId; action = null }, enabled = !busy)
        }
        if (chosen != null) {
            GreyNote("${chosen.items}. Manzil: ${chosen.address}")
            chosen.laterOrderCode?.let { Notice("Mijoz keyin yana buyurtma bergan: #$it. Avval undan sörang: bu taom ham kerakmi?", Tone.WARN) }
            Notice("Buyurtma tölangan bölib tiklanadi va restoranga boradi. Avval mijoz kutayotganini va restoran oçiqligini biling.", Tone.INFO)
        }
        options.forEach { o -> PickOption(REVIEW_LABELS[o.action] ?: o.label, action == o.action, { action = o.action; orderId = null }, enabled = !busy) }
        if (chosen == null) FormField(
            note, { if (it.length <= NOTE_MAX) note = it }, "Izoh", singleLine = false, enabled = !busy,
            hint = "Kamida $NOTE_MIN ta belgi. Masalan: #K7M2P, kam yuborgan. ${note.trim().length}/$NOTE_MAX",
        )
    }
}

/** "Karta ***4417 · 13:12". */
fun reviewPlace(r: ReviewDto): String = listOfNotNull("Karta ***${r.cardLast4}", r.restaurantName, stampOf(r.occurredAt).ifEmpty { null }).joinToString(" · ")

/** "karta ***8820", or null when the restaurant has no approved card of its own. */
/** The attached card is where the money goes; without one, the restaurant's own cards are the hint. */
fun payCards(attached: String?, own: List<String>?): List<String> = attached?.let { listOf(it.takeLast(4)) } ?: own.orEmpty()

@Composable
private fun PayoutCardSheet(a: MoneyAsk.PayoutCard, busy: Boolean, error: String?, onClose: () -> Unit, onYes: (String) -> Unit) {
    var number by rememberSaveable(a.restaurantId) { mutableStateOf("") }
    ActionSheet(
        title = "${a.name}: pul qaysi kartaga ötkaziladi?", subtitle = a.current?.let { "Hozirgi karta: ${groupCard(it)}" } ?: "Bir marta yozasiz, keyin nusxa olib ötkazasiz",
        confirmText = if (a.current == null) "Biriktiriş" else "Almaştiriş", onConfirm = { onYes(number) }, onDismiss = onClose, enabled = number.length == 16, busy = busy, error = error,
    ) {
        FormField(number, { number = cardDigits(it) }, "Karta raqami", hint = if (number.isEmpty()) "16 xona" else groupCard(number), keyboardType = KeyboardType.Number, enabled = !busy)
        Notice("Raqamni restoran bilan solişiring. Bu karta mijozlarga körinmaydi, faqat siz pul ötkazişingiz uçun.", Tone.INFO)
    }
}

fun cardsText(cards: List<String>): String? = if (cards.isEmpty()) null else "karta " + cards.joinToString(", ") { "***$it" }
