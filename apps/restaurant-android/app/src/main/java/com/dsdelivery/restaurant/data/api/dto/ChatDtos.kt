package com.dsdelivery.restaurant.data.api.dto

import com.google.gson.annotations.SerializedName

// Conversations of the restaurant: kind DS (with support) or FEEDBACK (a customer about the food; never says who wrote).
// Gson bypasses Kotlin null-safety, so fields an older or newer server may leave out are nullable.

data class ChatRowDto(
    @SerializedName("id") val id: String,
    @SerializedName("kind") val kind: String? = null,
    @SerializedName("orderId") val orderId: String? = null,
    @SerializedName("orderCode") val orderCode: String? = null,
    @SerializedName("lastText") val lastText: String? = null,
    @SerializedName("lastFrom") val lastFrom: String? = null,
    @SerializedName("lastAt") val lastAt: String? = null,
    @SerializedName("unread") val unread: Int = 0
) {
    val feedback: Boolean get() = kind == "FEEDBACK"
    val title: String get() = (if (feedback) "Mijoz fikri" else "DS yordam") + " • " + (orderCode?.let { "#$it" } ?: if (feedback) "Buyurtmasiz" else "Umumiy")
}

data class ChatListDto(
    @SerializedName("chats") val chats: List<ChatRowDto>? = null,
    @SerializedName("supportPhone") val supportPhone: String? = null
)

data class ChatInfoDto(
    @SerializedName("id") val id: String,
    @SerializedName("kind") val kind: String? = null,
    @SerializedName("status") val status: String? = null,
    @SerializedName("orderId") val orderId: String? = null,
    @SerializedName("orderCode") val orderCode: String? = null,
    @SerializedName("createdAt") val createdAt: String? = null
)

data class ChatOrderDto(
    @SerializedName("id") val id: String,
    @SerializedName("code") val code: String,
    @SerializedName("totalSom") val totalSom: Long = 0,
    @SerializedName("items") val items: String? = null
)

data class ChatRatingDto(
    @SerializedName("stars") val stars: Int = 0,
    @SerializedName("reasons") val reasons: List<String>? = null,
    @SerializedName("note") val note: String? = null
)

data class ChatCallDto(@SerializedName("phone") val phone: String? = null, @SerializedName("state") val state: String? = null)

data class ChatMessageDto(
    @SerializedName("id") val id: String,
    @SerializedName("from") val from: String? = null,
    @SerializedName("text") val text: String? = null,
    @SerializedName("topic") val topic: String? = null,
    @SerializedName("at") val at: String? = null,
    @SerializedName("seen") val seen: Boolean = false,
    @SerializedName("call") val call: ChatCallDto? = null
)

data class ChatThreadDto(
    @SerializedName("chat") val chat: ChatInfoDto,
    @SerializedName("order") val order: ChatOrderDto? = null,
    @SerializedName("rating") val rating: ChatRatingDto? = null,
    @SerializedName("messages") val messages: List<ChatMessageDto>? = null
)

data class ChatSendDto(@SerializedName("text") val text: String, @SerializedName("clientKey") val clientKey: String)

data class ChatToDsDto(
    @SerializedName("text") val text: String,
    @SerializedName("clientKey") val clientKey: String,
    @SerializedName("orderId") val orderId: String?,
    @SerializedName("topic") val topic: String?
)

data class ChatCallRequestDto(
    @SerializedName("phone") val phone: String,
    @SerializedName("clientKey") val clientKey: String,
    @SerializedName("orderId") val orderId: String?
)

data class ChatMoveDto(@SerializedName("reason") val reason: String)

data class ChatSentDto(@SerializedName("result") val result: String? = null, @SerializedName("chatId") val chatId: String? = null)
