package com.dsdelivery.restaurant.ui.screens.chat

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.dsdelivery.restaurant.data.api.dto.ChatThreadDto
import com.dsdelivery.restaurant.data.chat.ChatCenter
import com.dsdelivery.restaurant.data.chat.ChatTarget
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

/** Why the restaurant writes about an order: the code the server knows, the row's text and a first draft of the message. */
enum class ChatTopic(val label: String, val draft: String) {
    TAXI_LATE("Taksi kelmayapti", "Buyurtma tayyor, haydovchi hali kelmadi."),
    DISH_OUT("Taom tugab qoldi", "Taom tugab qoldi: "),
    CUSTOMER_NO_ANSWER("Mijoz telefonni ko‘tarmayapti", "Mijoz telefonni ko‘tarmayapti."),
    PAYMENT("To‘lov haqida savol", ""),
    OTHER("Boshqa savol", "")
}

data class ChatUiState(
    val thread: ChatThreadDto? = null,
    val loading: Boolean = true,
    /** The conversation does not exist yet: the first message opens it. */
    val fresh: Boolean = false,
    val offline: Boolean = false,
    val busy: Boolean = false,
    val notice: String? = null,
    /** Passed on to DS: the screen closes. */
    val moved: Boolean = false
)

class ChatViewModel(private val target: ChatTarget, private val repository: RestaurantRepository, private val center: ChatCenter) : ViewModel() {
    private val _state = MutableStateFlow(ChatUiState())
    val state: StateFlow<ChatUiState> = _state
    private var chatId: String? = target.chatId

    init {
        viewModelScope.launch { center.sent.drop(1).collect { load() } }
    }

    suspend fun load() {
        if (chatId == null) {
            val found = { center.chats.value.firstOrNull { !it.feedback && it.orderId == target.orderId }?.id }
            chatId = found()
            if (chatId == null) {
                val ok = center.refresh()
                chatId = found()
                if (chatId == null) { _state.update { it.copy(loading = false, fresh = ok, offline = !ok) }; return }
            }
        }
        val id = chatId ?: return
        when (val r = repository.getChat(id)) {
            is Resource.Success -> {
                center.openChatId = id
                center.markRead(id)
                _state.update { it.copy(thread = r.data, loading = false, fresh = false, offline = false) }
            }
            is Resource.Error -> _state.update { it.copy(loading = false, offline = r.cause !is retrofit2.HttpException, notice = if (it.thread == null && r.cause is retrofit2.HttpException) r.message else it.notice) }
            Resource.Loading -> {}
        }
    }

    fun send(text: String, topic: ChatTopic?) {
        val t = text.trim()
        if (t.isNotEmpty()) center.send(chatId?.let { ChatTarget(chatId = it) } ?: target, t, topic?.takeIf { chatId == null || _state.value.thread?.chat?.kind == "DS" }?.name)
    }

    private fun act(block: suspend () -> Resource<Unit>, after: suspend () -> Unit) {
        if (_state.value.busy) return
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            val r = block()
            _state.update { it.copy(busy = false, notice = (r as? Resource.Error)?.message) }
            if (r is Resource.Success) after()
        }
    }

    fun cancelCall(messageId: String) = act({ repository.cancelChatCall(messageId) }) { load() }

    fun moveToDs(reason: String) {
        val id = chatId ?: return
        act({ repository.moveChatToDs(id, reason) }) { center.refresh(); _state.update { it.copy(moved = true) } }
    }

    fun dismissNotice() = _state.update { it.copy(notice = null) }

    fun onHidden() { if (center.openChatId == chatId) center.openChatId = null }
}

/** The "Aloqa" page: asks DS to call back. */
class ContactViewModel(private val repository: RestaurantRepository, private val center: ChatCenter) : ViewModel() {
    data class State(val busy: Boolean = false, val error: String? = null)

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state

    fun requestCall(phone: String, onDone: () -> Unit) {
        if (_state.value.busy) return
        _state.value = State(busy = true)
        viewModelScope.launch {
            when (val r = repository.requestSupportCall(phone, UUID.randomUUID().toString())) {
                is Resource.Success -> { center.myPhone = phone; center.refresh(); _state.value = State(); onDone() }
                is Resource.Error -> _state.value = State(error = r.message)
                Resource.Loading -> {}
            }
        }
    }

    fun clearError() { _state.update { it.copy(error = null) } }
}
