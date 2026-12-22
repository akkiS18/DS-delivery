package com.dsdelivery.restaurant.data.chat

import android.content.Context
import com.dsdelivery.restaurant.data.alarm.AlarmNotifier
import com.dsdelivery.restaurant.data.api.dto.ChatRowDto
import com.dsdelivery.restaurant.data.auth.SessionState
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.parseIsoMillis
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import com.google.gson.Gson
import com.google.gson.annotations.SerializedName
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import retrofit2.HttpException
import java.util.UUID

/** Where a message goes: an existing conversation, or DS support (in general, or about one order) which the first message opens. */
data class ChatTarget(
    @SerializedName("chatId") val chatId: String? = null,
    @SerializedName("orderId") val orderId: String? = null
)

/** A message that has not reached the server yet. [error] is set when the server refused it: it is not repeated by itself then. */
data class PendingMessage(
    @SerializedName("key") val key: String,
    @SerializedName("target") val target: ChatTarget,
    @SerializedName("text") val text: String,
    @SerializedName("topic") val topic: String? = null,
    @SerializedName("error") val error: String? = null
)

/**
 * The restaurant's conversations for the whole app: the list with its unread counts, the short "new message" notice (never the order bell) and
 * the messages written without internet, which are kept on the phone and sent when it comes back. The same key is sent every time, so a repeat
 * after a lost answer is stored once.
 */
class ChatCenter(private val context: Context, private val repository: RestaurantRepository, reconnected: SharedFlow<Unit>) {
    private val prefs = context.getSharedPreferences("chats", Context.MODE_PRIVATE)
    private val gson = Gson()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val sending = Mutex()
    private val notifier by lazy { AlarmNotifier(context) }

    private val _chats = MutableStateFlow<List<ChatRowDto>>(emptyList())
    val chats: StateFlow<List<ChatRowDto>> = _chats

    private val _supportPhone = MutableStateFlow(prefs.getString(KEY_PHONE, null))
    /** The number DS support answers; null = the server has none, then no call button is shown. */
    val supportPhone: StateFlow<String?> = _supportPhone

    private val _outbox = MutableStateFlow(readOutbox())
    val outbox: StateFlow<List<PendingMessage>> = _outbox

    private val _sent = MutableStateFlow(0)
    /** Grows with every message that reached the server: an open conversation loads itself again. */
    val sent: StateFlow<Int> = _sent

    private val _openRequest = MutableStateFlow<String?>(null)
    /** The conversation whose notification was tapped. */
    val openRequest: StateFlow<String?> = _openRequest

    /** The conversation on the screen right now: its messages are not announced. */
    @Volatile var openChatId: String? = null

    init {
        scope.launch { reconnected.collect { flush(); refresh() } }
        scope.launch {
            var wasIn = false
            repository.sessionState.collect {
                // Another restaurant may sign in on this phone: nothing of the old one stays.
                if (it is SessionState.LoggedIn) wasIn = true else if (wasIn) { wasIn = false; clear() }
            }
        }
    }

    fun requestOpen(chatId: String?) { _openRequest.value = chatId }

    /** Loads the list; announces what is new. False when it could not be loaded. */
    suspend fun refresh(): Boolean {
        if (repository.sessionState.value !is SessionState.LoggedIn) return false
        val r = repository.getChats() as? Resource.Success ?: return false
        _chats.value = r.data.chats.orEmpty()
        if (r.data.supportPhone != _supportPhone.value) {
            _supportPhone.value = r.data.supportPhone
            prefs.edit().putString(KEY_PHONE, r.data.supportPhone).apply()
        }
        announce()
        if (_outbox.value.any { it.error == null }) flush()
        return true
    }

    fun markRead(chatId: String) {
        _chats.update { list -> list.map { if (it.id == chatId) it.copy(unread = 0) else it } }
        notifier.clearChat(chatId)
    }

    @Synchronized
    private fun announce() {
        val last = prefs.getLong(KEY_ANNOUNCED, 0)
        val fresh = _chats.value.filter { it.unread > 0 && it.lastFrom != "RESTAURANT" && (parseIsoMillis(it.lastAt) ?: 0) > last }
        if (fresh.isEmpty()) return
        prefs.edit().putLong(KEY_ANNOUNCED, fresh.maxOf { parseIsoMillis(it.lastAt) ?: 0 }).apply()
        fresh.filter { it.id != openChatId }.forEach { notifier.chatAlert(it.id, it.title, it.lastText.orEmpty()) }
    }

    fun send(target: ChatTarget, text: String, topic: String?) {
        change { it + PendingMessage(UUID.randomUUID().toString(), target, text, topic) }
        scope.launch { flush() }
    }

    fun retry(key: String) {
        change { list -> list.map { if (it.key == key) it.copy(error = null) else it } }
        scope.launch { flush() }
    }

    fun discard(key: String) = change { list -> list.filter { it.key != key } }

    /** Sends the waiting messages in their order; stops at the first one the network did not take. */
    private suspend fun flush() = sending.withLock {
        while (true) {
            val m = _outbox.value.firstOrNull { it.error == null } ?: return@withLock
            when (val r = repository.sendChatMessage(m.target, m.text, m.topic, m.key)) {
                is Resource.Success -> { discard(m.key); _sent.update { it + 1 } }
                is Resource.Error -> {
                    val code = (r.cause as? HttpException)?.code()
                    // No answer, or a server that is restarting: later. A refusal is shown and waits for the person.
                    if (code == null || code >= 500 || code == 401) return@withLock
                    change { list -> list.map { if (it.key == m.key) it.copy(error = r.message) else it } }
                }
                Resource.Loading -> return@withLock
            }
        }
    }

    @Synchronized
    private fun change(block: (List<PendingMessage>) -> List<PendingMessage>) {
        _outbox.value = block(_outbox.value)
        prefs.edit().putString(KEY_OUTBOX, gson.toJson(_outbox.value)).apply()
    }

    private fun clear() {
        _chats.value.forEach { notifier.clearChat(it.id) }
        _chats.value = emptyList()
        change { emptyList() }
        prefs.edit().remove(KEY_ANNOUNCED).remove(KEY_MY_PHONE).apply()
        _openRequest.value = null
    }

    /** The number typed last time for "Menga qo‘ng‘iroq qiling". */
    var myPhone: String
        get() = prefs.getString(KEY_MY_PHONE, null) ?: "+998 "
        set(value) = prefs.edit().putString(KEY_MY_PHONE, value).apply()

    private fun readOutbox(): List<PendingMessage> =
        runCatching { gson.fromJson<List<PendingMessage>>(prefs.getString(KEY_OUTBOX, null), object : TypeToken<List<PendingMessage>>() {}.type) }.getOrNull().orEmpty()

    private companion object {
        const val KEY_PHONE = "support_phone"
        const val KEY_OUTBOX = "outbox"
        const val KEY_ANNOUNCED = "announced_at"
        const val KEY_MY_PHONE = "my_phone"
    }
}
