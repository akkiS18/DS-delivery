package com.dsdelivery.admin.core

import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.ThreadMessageDto
import com.dsdelivery.admin.data.TicketActionResponse
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Conversations with restaurants share the outbox, the drafts and the notifications with the customers' ones; this in front of the id tells them apart. */
const val RESTAURANT_CHAT = "rc:"

enum class OutState { SENDING, SENT, FAILED }

/**
 * A message this phone has written. [key] goes to the server unchanged on every try, so a retry can never put the message in twice.
 * [known] = our own messages that were in the conversation when it was written: a later one with the same text is this one, arrived.
 */
data class OutMessage(val key: String, val text: String, val atMs: Long, val known: Set<String>, val state: OutState = OutState.SENDING)

/** The server said no (somebody else owns the conversation, it is closed...): the text goes back into the input field. */
data class Refused(val ticketId: String, val text: String, val why: ApiResult.Failed)

/** The part of [out] that is not in the conversation yet. Each arrived message settles one waiting message, so writing "Ha" twice shows it twice. */
fun stillOut(out: List<OutMessage>, messages: List<ThreadMessageDto>): List<OutMessage> {
    if (out.isEmpty()) return out
    val used = HashSet<String>()
    val left = out.filter { o ->
        val arrived = messages.firstOrNull { it.from == "ADMIN" && it.id !in o.known && it.id !in used && it.text.trim() == o.text }
        if (arrived != null) used.add(arrived.id)
        arrived == null
    }
    // An arrived message belongs to one of ours for good, or the same text written twice would settle twice on it.
    return if (used.isEmpty()) left else left.map { it.copy(known = it.known + used) }
}

/**
 * Sends chat messages in the order they were written, outside the screen: leaving the conversation does not stop a message, and a message shows at
 * once with its state, like in a messenger. Kept in memory only: a failed message waits for "Qayta yuboriş" while the app is alive.
 */
class ChatOutbox(
    private val scope: CoroutineScope,
    private val send: suspend (ticketId: String, key: String, text: String) -> ApiResult<TicketActionResponse>,
    private val onSignedOut: () -> Unit,
) {
    private val _out = MutableStateFlow<Map<String, List<OutMessage>>>(emptyMap())
    val out: StateFlow<Map<String, List<OutMessage>>> = _out.asStateFlow()

    /** Counts accepted messages: an open conversation reloads when it changes. */
    private val _delivered = MutableStateFlow(0)
    val delivered: StateFlow<Int> = _delivered.asStateFlow()

    val refused = MutableStateFlow<Refused?>(null)

    /** What was typed and not sent, per conversation. */
    val drafts = ConcurrentHashMap<String, String>()

    private val line = Mutex() // first in, first out

    fun post(ticketId: String, text: String, known: Set<String>, nowMs: Long = System.currentTimeMillis()) {
        val m = OutMessage(UUID.randomUUID().toString().replace("-", ""), text.trim(), nowMs, known)
        if (m.text.isEmpty()) return
        _out.update { it + (ticketId to (it[ticketId].orEmpty() + m)) }
        scope.launch { deliver(ticketId, m) }
    }

    fun retry(ticketId: String, key: String) {
        val m = _out.value[ticketId]?.firstOrNull { it.key == key && it.state == OutState.FAILED } ?: return
        mark(ticketId, key, OutState.SENDING)
        scope.launch { deliver(ticketId, m) }
    }

    /** Forgets the messages that are in the conversation by now. */
    fun settle(ticketId: String, messages: List<ThreadMessageDto>) = _out.update { all ->
        val left = stillOut(all[ticketId].orEmpty(), messages)
        if (left.isEmpty()) all - ticketId else all + (ticketId to left)
    }

    fun clear() { _out.value = emptyMap(); drafts.clear(); refused.value = null }

    private suspend fun deliver(ticketId: String, m: OutMessage) = line.withLock {
        when (val r = send(ticketId, m.key, m.text)) {
            is ApiResult.Ok -> { mark(ticketId, m.key, OutState.SENT); _delivered.update { it + 1 } }
            is ApiResult.Unauthorized -> onSignedOut()
            is ApiResult.Failed ->
                if (r.code >= 500) mark(ticketId, m.key, OutState.FAILED)
                else {
                    _out.update { it + (ticketId to it[ticketId].orEmpty().filter { x -> x.key != m.key }) }
                    drafts.merge(ticketId, m.text) { typed, back -> if (typed.isBlank()) back else typed }
                    refused.value = Refused(ticketId, m.text, r)
                }
            else -> mark(ticketId, m.key, OutState.FAILED)
        }
    }

    private fun mark(ticketId: String, key: String, state: OutState) = _out.update { all ->
        all + (ticketId to all[ticketId].orEmpty().map { if (it.key == key) it.copy(state = state) else it })
    }
}
