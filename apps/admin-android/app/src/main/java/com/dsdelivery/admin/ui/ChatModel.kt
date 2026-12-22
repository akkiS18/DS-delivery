package com.dsdelivery.admin.ui

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.dsdelivery.admin.core.OutMessage
import com.dsdelivery.admin.core.stillOut
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.ThreadMessageDto
import com.dsdelivery.admin.data.TicketHistoryResponse
import com.dsdelivery.admin.data.TicketRowDto
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// What the conversations list and the chat show, without Compose: unit-tested.

/** The server's stand-in for "no order" (a general question). */
internal const val NO_ORDER = "—"

/** One line of the chat, oldest first. */
sealed interface ChatRow {
    val key: String
    data class Day(val label: String) : ChatRow { override val key get() = "day-$label" }
    /** [by] = the name of ANOTHER administrator who wrote it; null for our own and the customer's. */
    data class Bubble(val m: ThreadMessageDto, val by: String?, val seen: Boolean) : ChatRow { override val key get() = m.id }
    data class Out(val m: OutMessage) : ChatRow { override val key get() = "out-${m.key}" }
}

private fun dayOf(iso: String, zone: ZoneId): LocalDate? = runCatching { Instant.parse(iso).atZone(zone).toLocalDate() }.getOrNull()

fun chatRows(
    messages: List<ThreadMessageDto>, out: List<OutMessage>, others: Collection<String>, customerSeenAt: String?,
    today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault(),
): List<ChatRow> {
    val rows = ArrayList<ChatRow>()
    var day: LocalDate? = null
    // Only forwards: with a phone clock that is behind, the same day would come twice, and two rows with one key crash the list.
    fun startDay(d: LocalDate?) { if (d != null && (day == null || d > day)) { day = d; rows += ChatRow.Day(dayLabel(d.toString(), today)) } }
    val seenAt = customerSeenAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
    messages.forEach { m ->
        startDay(dayOf(m.at, zone))
        val ours = m.from == "ADMIN"
        rows += ChatRow.Bubble(
            m, by = m.byName?.takeIf { ours && it in others },
            seen = ours && seenAt != null && runCatching { Instant.parse(m.at) }.getOrNull()?.let { it <= seenAt } == true,
        )
    }
    stillOut(out, messages).forEach {
        startDay(Instant.ofEpochMilli(it.atMs).atZone(zone).toLocalDate())
        rows += ChatRow.Out(it)
    }
    return rows
}

/** "14:05" today, "Keça", else "18.12": the time on a row of the list. */
fun listTime(iso: String, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault()): String {
    val d = dayOf(iso, zone) ?: return ""
    return if (d == today) stampOf(iso, today, zone) else dayLabel(d.toString(), today)
}

/** Second line of a row: what the conversation is about, and who has it when that is not us. */
fun aboutLine(t: TicketRowDto): String = listOfNotNull(
    if (t.orderCode == NO_ORDER) "Umumiy savol" else "${t.restaurantName} · #${t.orderCode}",
    when {
        t.status == "OPEN" -> "yangi"
        t.status == "IN_PROGRESS" && !t.mine -> t.assignedAdminName
        else -> null
    },
).joinToString(" · ")

/** Under the customer's name. The number counts delivered orders only, so it is a different one from "how many times they ordered". */
fun chatSubtitle(hasOrder: Boolean, earlier: Int?, viaApp: Boolean): String = listOfNotNull(
    earlier?.let { if (hasOrder) "${it + 1}-buyurtmasi" else if (it > 0) "$it ta buyurtma olgan" else "hali buyurtma olmagan" },
    if (viaApp) "ilovadan" else "Telegram",
).joinToString(" · ")

fun orderStatusLabel(status: String): Pair<String, Tone> = when (status) {
    "COMPLETED", "DELIVERY_ASSUMED" -> "Yetkazildi" to Tone.OK
    "CUSTOMER_CANCELLED", "RESTAURANT_REJECTED", "RESTAURANT_EXPIRED", "PAYMENT_EXPIRED", "CANCELLED", "FAILED" -> "Bekor" to Tone.URGENT
    "DRIVER_ASSIGNED" -> "Yölda" to Tone.INFO
    "READY", "TAXI_REQUESTED" -> "Tayyor" to Tone.INFO
    "ACCEPTED", "PREPARING" -> "Tayyorlanmoqda" to Tone.INFO
    else -> "Kutmoqda" to Tone.WARN
}

fun matchesTicket(t: TicketRowDto, query: String): Boolean {
    val q = query.trim()
    return q.isEmpty() || t.orderCode.contains(q.removePrefix("#"), ignoreCase = true) || t.restaurantName.contains(q, ignoreCase = true) ||
        t.customerName?.contains(q, ignoreCase = true) == true || t.lastText.contains(q, ignoreCase = true) || "#${t.number}" == q || "${t.number}" == q
}

/** "Tarix": resolved conversations page by page. An answer that belongs to an older search is thrown away. */
@Stable
class TicketHistory(private val fetch: suspend (cursor: String?, q: String) -> ApiResult<TicketHistoryResponse>) {
    /** null = nothing has arrived yet. */
    var rows by mutableStateOf<List<TicketRowDto>?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set
    /** The last page has arrived. */
    var ended by mutableStateOf(false)
        private set
    private var query = ""
    private var cursor: String? = null
    private var turn = 0

    /** Loads the first page. The rows on screen stay when nothing has changed, so coming back does not lose the place. */
    suspend fun start(q: String = query): ApiResult<TicketHistoryResponse> {
        val mine = ++turn
        if (q != query) { query = q; rows = null; ended = false; cursor = null }
        loading = true
        val r = try { fetch(null, q) } finally { if (mine == turn) loading = false }
        if (mine != turn) return r
        failed = r !is ApiResult.Ok
        if (r is ApiResult.Ok && rows?.take(r.data.items.size) != r.data.items) {
            rows = r.data.items
            cursor = r.data.nextCursor
            ended = cursor == null
        }
        return r
    }

    /** The next ten; does nothing while a page is on its way or after the last one. */
    suspend fun more() {
        val from = cursor ?: return
        if (loading) return
        val mine = ++turn
        loading = true
        val r = try { fetch(from, query) } finally { if (mine == turn) loading = false }
        if (mine != turn) return
        failed = r !is ApiResult.Ok
        if (r is ApiResult.Ok) {
            val have = rows.orEmpty()
            val ids = have.mapTo(HashSet()) { it.id }
            rows = have + r.data.items.filter { it.id !in ids }
            cursor = r.data.nextCursor
            ended = cursor == null
        }
    }
}
