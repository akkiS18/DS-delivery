package com.dsdelivery.admin.data

import com.google.gson.annotations.SerializedName

// Mirrors src/modules/admin-auth and src/modules/admin-attention (backend). Only the fields the app uses.

data class RequestCodeRequest(@SerializedName("telegramUserId") val telegramUserId: String)

data class RequestCodeResponse(
    @SerializedName("ok") val ok: Boolean,
    @SerializedName("validMinutes") val validMinutes: Int,
)

data class VerifyRequest(
    @SerializedName("telegramUserId") val telegramUserId: String,
    @SerializedName("code") val code: String,
    @SerializedName("deviceName") val deviceName: String?,
)

data class StagingEnterRequest(@SerializedName("deviceName") val deviceName: String? = null)

data class AdminInfo(@SerializedName("telegramUserId") val telegramUserId: String)

data class VerifyResponse(
    @SerializedName("accessToken") val accessToken: String,
    @SerializedName("expiresAt") val expiresAt: String,
    @SerializedName("admin") val admin: AdminInfo,
)

data class RestaurantRef(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("phone") val phone: String?,
)

/** One thing the administrator has to look at. [alarm] is decided by the server (not acknowledged, and not a quiet-hours item below critical). */
data class AttentionItem(
    @SerializedName("key") val key: String,
    @SerializedName("kind") val kind: String,
    @SerializedName("severity") val severity: String,
    @SerializedName("title") val title: String,
    @SerializedName("detail") val detail: String,
    @SerializedName("restaurant") val restaurant: RestaurantRef?,
    @SerializedName("orderCode") val orderCode: String?,
    @SerializedName("since") val since: String?,
    @SerializedName("ageSeconds") val ageSeconds: Long?,
    @SerializedName("acked") val acked: Boolean,
    @SerializedName("snoozeUntil") val snoozeUntil: String?,
    @SerializedName("alarm") val alarm: Boolean,
    /** An ordinary one-time notification (suspicious money, disputes, tickets...): listed and announced once, never rings. */
    @SerializedName("notify") val notify: Boolean = false,
    /** The server allows "Hal qilindi" for this item (stuck orders and a dark restaurant app; never money items). */
    @SerializedName("resolvable") val resolvable: Boolean = false,
)

data class QuietHours(
    @SerializedName("from") val from: String,
    @SerializedName("to") val to: String,
)

data class AttentionCounts(
    @SerializedName("total") val total: Int,
    @SerializedName("alarming") val alarming: Int,
    @SerializedName("critical") val critical: Int,
)

/** Something that simply happened (a new order, a ticket, a customer's reply): shown once as a pop-up, never listed. */
data class NewsItem(
    @SerializedName("key") val key: String,
    @SerializedName("kind") val kind: String,
    @SerializedName("title") val title: String,
    @SerializedName("detail") val detail: String,
    @SerializedName("orderCode") val orderCode: String?,
    @SerializedName("at") val at: String,
    /** The conversation a ticket line belongs to and who wrote it; null for an order and from an older server. */
    @SerializedName("ticketId") val ticketId: String? = null,
    @SerializedName("customerName") val customerName: String? = null,
    /** A message from a restaurant: its conversation. */
    @SerializedName("chatId") val chatId: String? = null,
)

data class AttentionResponse(
    @SerializedName("now") val now: String,
    @SerializedName("quiet") val quiet: QuietHours?,
    @SerializedName("quietActive") val quietActive: Boolean,
    @SerializedName("items") val items: List<AttentionItem>,
    @SerializedName("counts") val counts: AttentionCounts,
    /** null from a server older than this field. */
    @SerializedName("news") val news: List<NewsItem>? = null,
    /** Conversations where the customer wrote last; null from an older server. */
    @SerializedName("waitingTickets") val waitingTickets: Int? = null,
    /** Restaurants that wait for an answer or a call; null from an older server. */
    @SerializedName("waitingRestaurantChats") val waitingRestaurantChats: Int? = null,
)

/** A conversation of a restaurant: [kind] DS = with us, FEEDBACK = with a customer about the food (read-only here). */
data class RestaurantChatRowDto(
    @SerializedName("id") val id: String, @SerializedName("kind") val kind: String, @SerializedName("restaurantId") val restaurantId: String,
    @SerializedName("restaurantName") val restaurantName: String, @SerializedName("orderCode") val orderCode: String? = null,
    @SerializedName("lastText") val lastText: String, @SerializedName("lastFrom") val lastFrom: String, @SerializedName("lastAt") val lastAt: String,
    @SerializedName("unread") val unread: Int = 0, @SerializedName("callWaiting") val callWaiting: Boolean = false,
)
data class RestaurantChatsResponse(@SerializedName("chats") val chats: List<RestaurantChatRowDto>)
data class RestaurantChatInfoDto(
    @SerializedName("id") val id: String, @SerializedName("kind") val kind: String, @SerializedName("status") val status: String,
    @SerializedName("restaurantName") val restaurantName: String, @SerializedName("restaurantPhone") val restaurantPhone: String? = null, @SerializedName("orderCode") val orderCode: String? = null,
)
data class RestaurantChatOrderDto(@SerializedName("code") val code: String, @SerializedName("items") val items: String, @SerializedName("totalSom") val totalSom: Long)
data class RestaurantChatRatingDto(@SerializedName("stars") val stars: Int, @SerializedName("reasons") val reasons: List<String>, @SerializedName("note") val note: String? = null)
data class RestaurantCallDto(@SerializedName("phone") val phone: String, @SerializedName("state") val state: String)
data class RestaurantChatMessageDto(
    @SerializedName("id") val id: String, @SerializedName("from") val from: String, @SerializedName("text") val text: String, @SerializedName("topic") val topic: String? = null,
    @SerializedName("at") val at: String, @SerializedName("seen") val seen: Boolean = false, @SerializedName("byName") val byName: String? = null, @SerializedName("call") val call: RestaurantCallDto? = null,
)
data class RestaurantThreadDto(
    @SerializedName("chat") val chat: RestaurantChatInfoDto, @SerializedName("order") val order: RestaurantChatOrderDto? = null,
    @SerializedName("rating") val rating: RestaurantChatRatingDto? = null, @SerializedName("messages") val messages: List<RestaurantChatMessageDto>,
)
data class RestaurantChatSentDto(@SerializedName("result") val result: String, @SerializedName("chatId") val chatId: String? = null)

/** GET /api/v1/admin/today: the home screen numbers (Tashkent calendar day; real orders only). */
data class TodayDto(
    @SerializedName("day") val day: String,
    @SerializedName("orders") val orders: TodayOrders,
    @SerializedName("revenueSom") val revenueSom: Long,
    @SerializedName("cashSom") val cashSom: Long,
    @SerializedName("commissionDue") val commissionDue: TodayCommission,
    @SerializedName("openTickets") val openTickets: Int,
    @SerializedName("moneyReviews") val moneyReviews: Int,
    /** Daily morning VPS health snapshot; null before the first cron run or on an older server. */
    @SerializedName("serverHealth") val serverHealth: ServerHealthDto? = null,
    /** Today's orders with their details; null from a server older than this field. */
    @SerializedName("list") val list: List<TodayOrderDto>? = null,
    /** Every unfinished order, also one from before midnight; null from an older server (then the running ones of [list] are used). */
    @SerializedName("active") val active: List<TodayOrderDto>? = null,
    /** The raised delivery price while it is on; null = the normal price, or an older server. */
    @SerializedName("surge") val surge: SurgeDto? = null,
    @SerializedName("generatedAt") val generatedAt: String,
)

data class ServerHealthDto(
    @SerializedName("day") val day: String,
    @SerializedName("reportedAt") val reportedAt: String,
    /** OK | WARN | CRITICAL */
    @SerializedName("status") val status: String,
    @SerializedName("ram") val ram: ServerRamDto,
    @SerializedName("disk") val disk: ServerDiskDto,
    @SerializedName("uptimeHours") val uptimeHours: Double,
    @SerializedName("hadOutage") val hadOutage: Boolean,
    @SerializedName("outageCount") val outageCount: Int,
    @SerializedName("outageMinutes") val outageMinutes: Int,
    @SerializedName("outageSummary") val outageSummary: String,
    @SerializedName("containers") val containers: List<ServerContainerDto> = emptyList(),
)

data class ServerRamDto(
    @SerializedName("totalMb") val totalMb: Double,
    @SerializedName("usedMb") val usedMb: Double,
    @SerializedName("availMb") val availMb: Double,
    @SerializedName("usedPct") val usedPct: Int,
)

data class ServerDiskDto(
    @SerializedName("totalGb") val totalGb: Double,
    @SerializedName("usedGb") val usedGb: Double,
    @SerializedName("availGb") val availGb: Double,
    @SerializedName("usedPct") val usedPct: Int,
)

data class ServerContainerDto(
    @SerializedName("name") val name: String,
    @SerializedName("state") val state: String,
)

/** One of today's orders (GET /today "list"). Fields a server might leave out are nullable (Gson ignores Kotlin defaults). */
data class TodayOrderDto(
    @SerializedName("code") val code: String,
    @SerializedName("createdAt") val createdAt: String,
    @SerializedName("status") val status: String,
    /** DELIVERED | CANCELLED | IN_PROGRESS */
    @SerializedName("stage") val stage: String,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("totalSom") val totalSom: Long,
    /** CARD | CASH | CARD_MANUAL | null */
    @SerializedName("paymentMethod") val paymentMethod: String?,
    @SerializedName("items") val items: List<TodayOrderItem>?,
    @SerializedName("customer") val customer: TodayOrderCustomer,
    @SerializedName("delivery") val delivery: TodayOrderDelivery,
    @SerializedName("rating") val rating: Int?,
    @SerializedName("tickets") val tickets: Int,
    @SerializedName("steps") val steps: List<TodayOrderStep>?,
    // Added 2026-12-12 for the new order card; all null from an older server.
    @SerializedName("restaurantId") val restaurantId: String? = null,
    /** "Boşqariş" (2026-12-16): restaurant / taxi buttons the administrator may press now; null from an older server. */
    @SerializedName("adminActions") val adminActions: List<String>? = null,
    @SerializedName("restaurantPhone") val restaurantPhone: String? = null,
    @SerializedName("restaurantPhone2") val restaurantPhone2: String? = null,
    @SerializedName("paid") val paid: Boolean? = null,
    @SerializedName("accepted") val accepted: Boolean? = null,
    @SerializedName("track") val track: List<TodayOrderTrack>? = null,
    @SerializedName("closeReason") val closeReason: String? = null,
    /** The order's unresolved conversation: "Mijozga yoziş" continues it. */
    @SerializedName("openTicketId") val openTicketId: String? = null,
    /** "Bitta taom tugagan": what ran out and what the customer decided; null = nothing ran out. */
    @SerializedName("shortage") val shortage: ShortageInfo? = null,
)

data class ShortageDish(@SerializedName("name") val name: String, @SerializedName("quantity") val quantity: Int)
data class ShortageInfo(
    /** ASKED | PAYING | KEPT | CANCELLED */
    @SerializedName("state") val state: String,
    @SerializedName("missing") val missing: List<ShortageDish>? = null,
    @SerializedName("added") val added: List<ShortageDish>? = null,
    @SerializedName("answerBy") val answerBy: String? = null,
    @SerializedName("refundSom") val refundSom: Long = 0,
    @SerializedName("extraSom") val extraSom: Long = 0,
    @SerializedName("newTotalSom") val newTotalSom: Long? = null,
)

/** One dot of the progress line. state: DONE | CURRENT | FUTURE | CANCELLED. */
data class TodayOrderTrack(
    @SerializedName("key") val key: String,
    @SerializedName("label") val label: String,
    @SerializedName("at") val at: String?,
    @SerializedName("state") val state: String,
)

data class TodayOrderItem(
    @SerializedName("name") val name: String,
    @SerializedName("quantity") val quantity: Int,
    @SerializedName("subtotalSom") val subtotalSom: Long,
)

data class TodayOrderCustomer(
    @SerializedName("name") val name: String?,
    @SerializedName("phone") val phone: String?,
    @SerializedName("telegramUserId") val telegramUserId: String?,
    /** TELEGRAM | APP | APP_OR_TELEGRAM */
    @SerializedName("channel") val channel: String,
    @SerializedName("earlierOrders") val earlierOrders: Int,
)

data class TodayOrderDelivery(
    /** TAXI | SELF | PICKUP | COURIER */
    @SerializedName("mode") val mode: String,
    @SerializedName("address") val address: String,
    @SerializedName("lat") val lat: Double?,
    @SerializedName("lng") val lng: Double?,
    @SerializedName("taxiCompany") val taxiCompany: String?,
    /** TAXI | COURIER | RESTAURANT | null */
    @SerializedName("confirmedBy") val confirmedBy: String?,
    @SerializedName("deliveredAt") val deliveredAt: String?,
    @SerializedName("customerReceivedAt") val customerReceivedAt: String?,
    /** Restaurant -> customer along car roads in metres (same as the taxi and courier apps); null = unknown. */
    @SerializedName("roadM") val roadM: Int? = null,
    @SerializedName("courierName") val courierName: String? = null,
    /** "Manzil özgardi" may be pressed; null from an older server. */
    @SerializedName("canChangeAddress") val canChangeAddress: Boolean? = null,
)

data class TodayOrderStep(
    @SerializedName("at") val at: String,
    @SerializedName("text") val text: String,
)

data class TodayOrders(
    @SerializedName("total") val total: Int,
    /** Accepted by the restaurant (delivered ones included, closed ones not); null from an older server. */
    @SerializedName("accepted") val accepted: Int? = null,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("cancelled") val cancelled: Int,
    @SerializedName("inProgress") val inProgress: Int,
)

/** GET /api/v1/admin/orders: all-time / period order history (real orders only). */
data class OrderHistoryResponse(
    @SerializedName("period") val period: String,
    @SerializedName("from") val from: String? = null,
    @SerializedName("to") val to: String? = null,
    @SerializedName("summary") val summary: OrderHistorySummaryDto,
    @SerializedName("list") val list: List<TodayOrderDto>,
    @SerializedName("hasMore") val hasMore: Boolean,
    @SerializedName("nextOffset") val nextOffset: Int?,
    @SerializedName("generatedAt") val generatedAt: String,
)

data class OrderHistorySummaryDto(
    @SerializedName("total") val total: Int,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("cancelled") val cancelled: Int,
    @SerializedName("inProgress") val inProgress: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
    @SerializedName("cashSom") val cashSom: Long,
)

data class TodayCommission(
    @SerializedName("restaurants") val restaurants: Int,
    @SerializedName("amountSom") val amountSom: Long,
)

data class AckRequest(
    @SerializedName("key") val key: String,
    @SerializedName("minutes") val minutes: Int?,
)

/** "Hal qilindi": the item is closed for good (a new problem under the same key shows again). */
data class ResolveRequest(
    @SerializedName("key") val key: String,
    @SerializedName("note") val note: String? = null,
)

data class ResolveResponse(
    @SerializedName("ok") val ok: Boolean,
    @SerializedName("resolvedAt") val resolvedAt: String,
)

data class AckResponse(
    @SerializedName("ok") val ok: Boolean,
    @SerializedName("snoozeUntil") val snoozeUntil: String,
)

/** Either [off] = true, or both [from] and [to] ("HH:MM"). Null fields are not sent. */
data class QuietRequest(
    @SerializedName("off") val off: Boolean? = null,
    @SerializedName("from") val from: String? = null,
    @SerializedName("to") val to: String? = null,
)

data class QuietResponse(
    @SerializedName("ok") val ok: Boolean,
    @SerializedName("quiet") val quiet: QuietHours?,
    @SerializedName("quietActive") val quietActive: Boolean,
)

data class LogoutAllResponse(@SerializedName("closed") val closed: Int)

data class ApiErrorBody(
    @SerializedName("error") val error: String?,
    @SerializedName("message") val message: String?,
    @SerializedName("retryAfterSeconds") val retryAfterSeconds: Int?,
    /** OPEN_PAYMENTS: how many unpaid card payments block switching a restaurant. */
    @SerializedName("count") val count: Int? = null,
    /** BLOCKED: why real payments cannot be opened. */
    @SerializedName("blockers") val blockers: List<String>? = null,
    /** CHANGED: the amount now due, when it moved under the administrator's hands. */
    @SerializedName("amountSom") val amountSom: Long? = null,
    /** TELEGRAM_TAKEN: the restaurant that already uses that Telegram account. */
    @SerializedName("otherSlug") val otherSlug: String? = null,
    /** REMOVAL_BLOCKED: OPEN_ORDERS / OPEN_REFUNDS / OPEN_DISPATCHES. */
    @SerializedName("reason") val reason: String? = null,
    /** ALREADY_CLAIMED / NOT_YOURS: who owns the ticket. */
    @SerializedName("assignedAdminName") val assignedAdminName: String? = null,
    /** ALREADY_ACTIVE: the number of the ticket that is still open for that order. */
    @SerializedName("number") val number: Int? = null,
    /** ZONE_OVERLAP: the active zone the new shape would overlap. */
    @SerializedName("zoneName") val zoneName: String? = null,
)

// ---- A2: money review, cards, platform pool (src/modules/admin-money) ----

data class ReviewDto(
    @SerializedName("id") val id: String,
    @SerializedName("cardLast4") val cardLast4: String,
    @SerializedName("amountSom") val amountSom: Long,
    @SerializedName("occurredAt") val occurredAt: String,
    @SerializedName("emailReceivedAt") val emailReceivedAt: String?,
    @SerializedName("reason") val reason: String?,
    @SerializedName("reasonText") val reasonText: String,
    @SerializedName("source") val source: String,
    @SerializedName("restaurantName") val restaurantName: String?,
    /** Expired orders this late money can be joined to. Null on an older server. */
    @SerializedName("candidates") val candidates: List<LinkCandidateDto>? = null,
)

data class LinkCandidateDto(
    @SerializedName("orderId") val orderId: String,
    @SerializedName("orderCode") val orderCode: String,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("createdAt") val createdAt: String,
    @SerializedName("items") val items: String,
    @SerializedName("address") val address: String,
    /** The customer ordered again afterwards: ask him first. */
    @SerializedName("laterOrderCode") val laterOrderCode: String?,
)

data class LinkRequest(@SerializedName("orderId") val orderId: String)
data class LinkResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("orderCode") val orderCode: String)

data class StaleDto(
    @SerializedName("orderCode") val orderCode: String?,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("amountSom") val amountSom: Long,
    @SerializedName("matchedAt") val matchedAt: String,
    @SerializedName("restaurantPhone") val restaurantPhone: String? = null,
)

data class ReviewActionDto(@SerializedName("action") val action: String, @SerializedName("label") val label: String)

data class MoneyResponse(
    @SerializedName("reviews") val reviews: List<ReviewDto>,
    @SerializedName("stale") val stale: List<StaleDto>,
    @SerializedName("actions") val actions: List<ReviewActionDto>,
)

data class HandleReviewRequest(@SerializedName("action") val action: String, @SerializedName("note") val note: String)

/** result is HANDLED, or ALREADY_HANDLED when somebody (or a double tap) closed it first. */
data class HandleReviewResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String)

data class CardRowDto(
    @SerializedName("id") val id: String,
    @SerializedName("last4") val last4: String,
    @SerializedName("masked") val masked: String,
    @SerializedName("status") val status: String,
    @SerializedName("restaurant") val restaurant: String,
    @SerializedName("platform") val platform: Boolean,
    @SerializedName("restaurantPhone") val restaurantPhone: String? = null,
)

data class CardsResponse(@SerializedName("cards") val cards: List<CardRowDto>)

data class CardRestaurantDto(@SerializedName("name") val name: String, @SerializedName("phone") val phone: String?)

/** [number] (grouped, full) is only sent while the card waits for approval. */
data class CardDetailDto(
    @SerializedName("id") val id: String,
    @SerializedName("last4") val last4: String,
    @SerializedName("status") val status: String,
    @SerializedName("holderName") val holderName: String?,
    @SerializedName("createdAt") val createdAt: String,
    @SerializedName("number") val number: String?,
    @SerializedName("restaurant") val restaurant: CardRestaurantDto?,
)

data class DecisionRequest(@SerializedName("decision") val decision: String)
data class DecisionResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String, @SerializedName("last4") val last4: String)

data class PoolCardDto(
    @SerializedName("id") val id: String,
    @SerializedName("last4") val last4: String,
    @SerializedName("status") val status: String,
    @SerializedName("holderName") val holderName: String?,
    @SerializedName("turnoverSom") val turnoverSom: Long,
    /** Null when the cap is off (0 = unlimited). */
    @SerializedName("percent") val percent: Int?,
    @SerializedName("level") val level: String,
)

data class PoolRestaurantDto(
    @SerializedName("slug") val slug: String,
    @SerializedName("name") val name: String,
    @SerializedName("collectsToPlatform") val collectsToPlatform: Boolean,
)

data class PoolResponse(
    @SerializedName("capSom") val capSom: Long,
    @SerializedName("days") val days: Int,
    @SerializedName("cards") val cards: List<PoolCardDto>,
    @SerializedName("restaurants") val restaurants: List<PoolRestaurantDto>,
)

data class PlatformCardRequest(@SerializedName("number") val number: String, @SerializedName("holderName") val holderName: String)
data class PlatformCardResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("last4") val last4: String)

data class CollectRequest(@SerializedName("slug") val slug: String, @SerializedName("on") val on: Boolean)
data class CollectResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String, @SerializedName("name") val name: String)

// ---- A3a: platform settings, restaurants, ratings, commission (src/modules/admin-platform) ----

data class PaymentsPanelDto(
    @SerializedName("open") val open: Boolean,
    /** False on a test server: the door is only enforced in production. */
    @SerializedName("gateActive") val gateActive: Boolean,
    @SerializedName("mode") val mode: String,
    @SerializedName("blockers") val blockers: List<String>,
)
data class CashDto(@SerializedName("enabled") val enabled: Boolean, @SerializedName("maxOrderSom") val maxOrderSom: Long)
data class FeeDto(
    @SerializedName("mode") val mode: String,
    @SerializedName("percentBp") val percentBp: Int,
    /** The separate platform line (mode LINE). Gson skips Kotlin defaults, so an older server's missing fields arrive as 0 / false: the screen treats 0 as 5 000. */
    @SerializedName("lineSom") val lineSom: Long = 5000,
    @SerializedName("lineWaived") val lineWaived: Boolean = false,
)
data class RankingDto(@SerializedName("enabled") val enabled: Boolean)

data class SettingsDto(
    @SerializedName("payments") val payments: PaymentsPanelDto,
    @SerializedName("cash") val cash: CashDto,
    @SerializedName("fee") val fee: FeeDto,
    @SerializedName("taxiMode") val taxiMode: String,
    @SerializedName("ranking") val ranking: RankingDto,
)

/** Every settings change answers with the new state, so the screen never shows a stale switch. */
data class SettingsChangeResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String, @SerializedName("settings") val settings: SettingsDto)

data class OpenRequest(@SerializedName("open") val open: Boolean)
data class EnabledRequest(@SerializedName("enabled") val enabled: Boolean)
data class FeeRequest(
    @SerializedName("mode") val mode: String,
    @SerializedName("percent") val percent: Double? = null,
    @SerializedName("lineSom") val lineSom: Int? = null,
    @SerializedName("lineWaived") val lineWaived: Boolean? = null,
)
data class CashMaxRequest(@SerializedName("maxOrderSom") val maxOrderSom: Long)
data class ModeRequest(@SerializedName("mode") val mode: String)
data class ActiveRequest(@SerializedName("active") val active: Boolean)

data class AvgDto(@SerializedName("count") val count: Int, @SerializedName("avg") val avg: Double?)
data class RatedRestaurantDto(
    @SerializedName("name") val name: String,
    @SerializedName("slug") val slug: String,
    @SerializedName("count") val count: Int,
    @SerializedName("avg") val avg: Double?,
    @SerializedName("last30") val last30: AvgDto,
    @SerializedName("score") val score: Double,
)
data class LowRatingDto(
    @SerializedName("restaurant") val restaurant: String,
    @SerializedName("stars") val stars: Int,
    @SerializedName("reasons") val reasons: List<String>,
    @SerializedName("note") val note: String?,
    @SerializedName("at") val at: String,
)
data class RatingsDto(
    @SerializedName("rankingOn") val rankingOn: Boolean,
    @SerializedName("restaurants") val restaurants: List<RatedRestaurantDto>,
    @SerializedName("lowRecent") val lowRecent: List<LowRatingDto>,
    @SerializedName("reasonLabels") val reasonLabels: Map<String, String>,
)

data class AdminRestaurantDto(
    @SerializedName("id") val id: String,
    @SerializedName("slug") val slug: String,
    @SerializedName("name") val name: String,
    @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("isPaused") val isPaused: Boolean,
    @SerializedName("staffLinked") val staffLinked: Boolean,
    @SerializedName("hasPassword") val hasPassword: Boolean,
    /** Whether an administrator has issued the 4-digit Moliya code (older servers do not send it: false). */
    @SerializedName("hasFinancePin") val hasFinancePin: Boolean = false,
    @SerializedName("enabledCards") val enabledCards: Int,
    @SerializedName("pendingCards") val pendingCards: Int,
    // Added 2026-12-20; null from an older server.
    @SerializedName("phone") val phone: String? = null,
    @SerializedName("address") val address: String? = null,
    /** A second number, only for the administrator (2026-12-25); null from an older server. */
    @SerializedName("phone2") val phone2: String? = null,
    /** With isPaused: when it opens again by itself (null = until somebody opens it) and why it was closed here (2026-12-31); null from an older server. */
    @SerializedName("pausedUntil") val pausedUntil: String? = null,
    @SerializedName("pauseReason") val pauseReason: String? = null,
)
/** Close a restaurant for some days: [openDay] "2027-01-03" is the first day it works again, null = until somebody opens it. */
data class RestaurantPauseRequest(
    @SerializedName("paused") val paused: Boolean,
    @SerializedName("reason") val reason: String? = null,
    @SerializedName("openDay") val openDay: String? = null,
)
data class RestaurantPauseResponse(
    @SerializedName("result") val result: String,
    @SerializedName("pausedUntil") val pausedUntil: String? = null,
    @SerializedName("waitingOrders") val waitingOrders: Int = 0,
)
data class RestaurantsResponse(@SerializedName("restaurants") val restaurants: List<AdminRestaurantDto>)
data class ActiveResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String, @SerializedName("signedOut") val signedOut: Int)

// A3b: add a restaurant, new password, Telegram staff link, photo, delete/archive.
data class CreateRestaurantRequest(
    @SerializedName("name") val name: String,
    @SerializedName("pickupAddress") val pickupAddress: String,
    @SerializedName("pickupPhone") val pickupPhone: String? = null,
)
/** An empty phone removes it. A null second phone is not sent: the server keeps what it has (and an older server would refuse the field). */
data class RestaurantContactRequest(
    @SerializedName("pickupAddress") val pickupAddress: String,
    @SerializedName("pickupPhone") val pickupPhone: String,
    @SerializedName("pickupPhone2") val pickupPhone2: String? = null,
)
/** The one-time login handed out by "new restaurant" and "new password". The password is never shown again. */
data class CredentialResponse(
    @SerializedName("ok") val ok: Boolean,
    @SerializedName("slug") val slug: String,
    @SerializedName("name") val name: String,
    @SerializedName("password") val password: String,
)
/** The one-time 4-digit Moliya code. It is never shown again; a new one replaces it. */
data class FinancePinResponse(
    @SerializedName("ok") val ok: Boolean,
    @SerializedName("name") val name: String,
    @SerializedName("pin") val pin: String,
)
data class StaffRequest(@SerializedName("telegramId") val telegramId: String)
data class NameResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("name") val name: String)
data class ImageResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("version") val version: Int)
/** What removal WOULD do: result is DELETE, ARCHIVE or BLOCKED (with reason + count). */
data class RemovalPlanDto(
    @SerializedName("result") val result: String,
    @SerializedName("name") val name: String? = null,
    @SerializedName("orders") val orders: Int? = null,
    @SerializedName("dueSom") val dueSom: Long? = null,
    @SerializedName("reason") val reason: String? = null,
    @SerializedName("count") val count: Int? = null,
)
data class RemovalPlanResponse(@SerializedName("plan") val plan: RemovalPlanDto)
data class RemoveRequest(@SerializedName("expected") val expected: String)
data class RemoveResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String, @SerializedName("name") val name: String)

// A4a: support inbox.
data class TicketRowDto(
    @SerializedName("id") val id: String,
    @SerializedName("number") val number: Int,
    @SerializedName("status") val status: String,
    @SerializedName("assignedAdminName") val assignedAdminName: String? = null,
    @SerializedName("mine") val mine: Boolean = false,
    @SerializedName("orderCode") val orderCode: String,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("customerName") val customerName: String? = null,
    @SerializedName("createdAt") val createdAt: String,
    @SerializedName("lastAt") val lastAt: String,
    @SerializedName("lastFrom") val lastFrom: String,
    @SerializedName("lastText") val lastText: String,
    @SerializedName("waiting") val waiting: Boolean = false,
    /** Customer messages since our last answer; null from an older server. */
    @SerializedName("unanswered") val unanswered: Int? = null,
    /** We wrote last and the customer has opened the conversation in the app since. */
    @SerializedName("seen") val seen: Boolean? = null,
    @SerializedName("resolvedAt") val resolvedAt: String? = null,
)
data class InboxResponse(@SerializedName("active") val active: List<TicketRowDto>, @SerializedName("resolved") val resolved: List<TicketRowDto>)
/** GET /tickets/history: resolved conversations, ten at a time; [nextCursor] null = that was the last page. */
data class TicketHistoryResponse(@SerializedName("items") val items: List<TicketRowDto>, @SerializedName("nextCursor") val nextCursor: String? = null)
data class ThreadOrderDto(
    @SerializedName("code") val code: String, @SerializedName("status") val status: String,
    @SerializedName("totalSom") val totalSom: Long, @SerializedName("restaurantName") val restaurantName: String,
    /** "2× Oş, 1× Çoy"; null from an older server. */
    @SerializedName("items") val items: String? = null,
)
data class ThreadCustomerDto(
    @SerializedName("name") val name: String? = null, @SerializedName("phone") val phone: String? = null, @SerializedName("viaApp") val viaApp: Boolean = false,
    /** Orders delivered before this one; null from an older server. */
    @SerializedName("earlierOrders") val earlierOrders: Int? = null,
)
/** One "Boşqariş" tap: the server checks that the order is still [expectedStatus] and the action is still on offer. */
data class AdminActRequest(
    @SerializedName("action") val action: String,
    @SerializedName("expectedStatus") val expectedStatus: String,
    @SerializedName("reason") val reason: String,
    @SerializedName("note") val note: String? = null,
    @SerializedName("rejectReason") val rejectReason: String? = null,
    @SerializedName("courierId") val courierId: String? = null,
    @SerializedName("taxiCompanyId") val taxiCompanyId: String? = null,
    @SerializedName("deliveryFeeSom") val deliveryFeeSom: Int? = null,
)
/** A new address: [arrived] = the driver already stood at the old one, so that way is paid too. */
data class PlaceRequest(
    @SerializedName("lat") val lat: Double, @SerializedName("lng") val lng: Double, @SerializedName("arrived") val arrived: Boolean = false,
)
data class NewAddressRequest(
    @SerializedName("lat") val lat: Double, @SerializedName("lng") val lng: Double, @SerializedName("arrived") val arrived: Boolean,
    /** The price told to the customer; the server refuses when it is no longer the price. */
    @SerializedName("expectedSom") val expectedSom: Long, @SerializedName("note") val note: String? = null,
)
data class AddressPriceDto(
    @SerializedName("oldSom") val oldSom: Long?, @SerializedName("newSom") val newSom: Long, @SerializedName("arrived") val arrived: Boolean,
    @SerializedName("roadM") val roadM: Int, @SerializedName("collectSom") val collectSom: Long,
    /** Already paid by card for the way; null = the customer pays all of it at the door. */
    @SerializedName("onCardSom") val onCardSom: Long? = null,
)
data class AddressChangedDto(@SerializedName("changed") val changed: Boolean, @SerializedName("newSom") val newSom: Long)
data class AdminActResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("status") val status: String)
data class ThreadMessageDto(
    @SerializedName("id") val id: String, @SerializedName("from") val from: String, @SerializedName("text") val text: String,
    @SerializedName("at") val at: String, @SerializedName("byName") val byName: String? = null, @SerializedName("failed") val failed: Boolean = false,
    /** Deleted by an administrator: the customer no longer sees it, we show it struck through. */
    @SerializedName("deleted") val deleted: Boolean = false,
)
data class OtherAdminDto(@SerializedName("telegramId") val telegramId: String, @SerializedName("name") val name: String)
data class ThreadDto(
    @SerializedName("ticket") val ticket: TicketRowDto,
    @SerializedName("order") val order: ThreadOrderDto,
    @SerializedName("customer") val customer: ThreadCustomerDto,
    @SerializedName("messages") val messages: List<ThreadMessageDto>,
    @SerializedName("others") val others: List<OtherAdminDto>,
    /** When the customer last opened the conversation in the app: everything we wrote before that has been read. */
    @SerializedName("customerSeenAt") val customerSeenAt: String? = null,
)
/** One id per tap, resent unchanged when the tap is retried: the server applies it once. */
data class KeyRequest(@SerializedName("clientKey") val clientKey: String)
data class ReassignRequest(@SerializedName("clientKey") val clientKey: String, @SerializedName("targetTelegramId") val targetTelegramId: String)
data class ReplyRequest(@SerializedName("clientKey") val clientKey: String, @SerializedName("text") val text: String)
/** POST /orders/{code}/chat: the conversation the message went into. */
data class OrderChatResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String, @SerializedName("ticketId") val ticketId: String)

data class TicketActionResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("result") val result: String)

// A4b: taxi problems and taxi companies.
data class ProblemRowDto(
    @SerializedName("id") val id: String, @SerializedName("orderCode") val orderCode: String, @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("companyName") val companyName: String, @SerializedName("status") val status: String, @SerializedName("attemptNo") val attemptNo: Int,
    @SerializedName("updatedAt") val updatedAt: String,
)
data class ProblemsResponse(@SerializedName("problems") val problems: List<ProblemRowDto>)
data class HistoryItemDto(@SerializedName("attemptNo") val attemptNo: Int, @SerializedName("companyName") val companyName: String, @SerializedName("status") val status: String)
data class CompanyChoiceDto(@SerializedName("id") val id: String, @SerializedName("name") val name: String)
data class ProblemDetailDto(
    @SerializedName("id") val id: String, @SerializedName("orderCode") val orderCode: String, @SerializedName("orderStatus") val orderStatus: String,
    @SerializedName("restaurantName") val restaurantName: String, @SerializedName("addressText") val addressText: String,
    @SerializedName("attemptNo") val attemptNo: Int, @SerializedName("companyName") val companyName: String, @SerializedName("status") val status: String,
    @SerializedName("history") val history: List<HistoryItemDto>, @SerializedName("open") val open: Boolean,
    @SerializedName("companies") val companies: List<CompanyChoiceDto>,
)
/** action: RETRY_SAME / REASSIGN / DRIVER_SENT. The note is the administrator's written confirmation (10-300 characters). */
data class RecoverRequest(
    @SerializedName("action") val action: String, @SerializedName("note") val note: String, @SerializedName("companyId") val companyId: String? = null,
)
data class RecoverResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("action") val action: String, @SerializedName("companyName") val companyName: String? = null)
data class CompanyRowDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String, @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("login") val login: String? = null, @SerializedName("operatorLinked") val operatorLinked: Boolean = false,
    @SerializedName("reachable") val reachable: Boolean = false,
)
data class CompaniesResponse(@SerializedName("companies") val companies: List<CompanyRowDto>)
data class NameRequest(@SerializedName("name") val name: String)
/** The one-time taxi login: shown once, never stored by the server in clear. */
data class TaxiCredentialResponse(
    @SerializedName("ok") val ok: Boolean, @SerializedName("name") val name: String,
    @SerializedName("login") val login: String, @SerializedName("password") val password: String,
)

/** A4c: refunds. The platform never moves money; the administrator only confirms, with a written note, after checking independently. */
data class RefundRowDto(
    @SerializedName("id") val id: String, @SerializedName("number") val number: Int, @SerializedName("orderCode") val orderCode: String,
    @SerializedName("restaurantName") val restaurantName: String, @SerializedName("status") val status: String, @SerializedName("kind") val kind: String,
    @SerializedName("reason") val reason: String? = null, @SerializedName("paidSom") val paidSom: Long, @SerializedName("approvedSom") val approvedSom: Long? = null,
    @SerializedName("requestedAt") val requestedAt: String, @SerializedName("lastAt") val lastAt: String, @SerializedName("canConfirm") val canConfirm: Boolean,
    /** The customer paid onto a platform card: the administrator (not the restaurant) sends this refund. */
    @SerializedName("byPlatform") val byPlatform: Boolean = false, @SerializedName("canSend") val canSend: Boolean = false,
    @SerializedName("restaurantPhone") val restaurantPhone: String? = null, @SerializedName("customerName") val customerName: String? = null,
    @SerializedName("customerPhone") val customerPhone: String? = null, @SerializedName("decidedAt") val decidedAt: String? = null,
    @SerializedName("sentAt") val sentAt: String? = null, @SerializedName("confirmedAt") val confirmedAt: String? = null,
)
data class RefundsResponse(@SerializedName("open") val open: List<RefundRowDto>, @SerializedName("recent") val recent: List<RefundRowDto>)
data class RefundEventDto(
    @SerializedName("at") val at: String, @SerializedName("actor") val actor: String, @SerializedName("action") val action: String,
    @SerializedName("from") val from: String? = null, @SerializedName("to") val to: String? = null,
)
data class RefundDetailDto(
    @SerializedName("id") val id: String, @SerializedName("number") val number: Int, @SerializedName("orderCode") val orderCode: String,
    @SerializedName("restaurantName") val restaurantName: String, @SerializedName("status") val status: String, @SerializedName("kind") val kind: String,
    @SerializedName("reason") val reason: String? = null, @SerializedName("paidSom") val paidSom: Long, @SerializedName("approvedSom") val approvedSom: Long? = null,
    @SerializedName("requestedAt") val requestedAt: String, @SerializedName("lastAt") val lastAt: String, @SerializedName("canConfirm") val canConfirm: Boolean,
    @SerializedName("byPlatform") val byPlatform: Boolean = false, @SerializedName("canSend") val canSend: Boolean = false,
    @SerializedName("rejectReason") val rejectReason: String? = null, @SerializedName("confirmNote") val confirmNote: String? = null,
    @SerializedName("confirmedByType") val confirmedByType: String? = null, @SerializedName("hasReceipt") val hasReceipt: Boolean = false,
    @SerializedName("restaurantPhone") val restaurantPhone: String? = null, @SerializedName("customerName") val customerName: String? = null,
    @SerializedName("customerPhone") val customerPhone: String? = null, @SerializedName("events") val events: List<RefundEventDto> = emptyList(),
    @SerializedName("decidedAt") val decidedAt: String? = null, @SerializedName("sentAt") val sentAt: String? = null, @SerializedName("confirmedAt") val confirmedAt: String? = null,
    @SerializedName("customerOnTelegram") val customerOnTelegram: Boolean = false, @SerializedName("openTicketId") val openTicketId: String? = null,
)
data class SentRefundRequest(@SerializedName("bankReference") val bankReference: String)
data class ConfirmRefundRequest(@SerializedName("note") val note: String)
data class OkResponse(@SerializedName("ok") val ok: Boolean)

/** "Aksiya": 1+1 promotions and the home-screen slides (news and offers). */
data class PromoOverviewDto(
    @SerializedName("promotions") val promotions: List<PromoDto>,
    @SerializedName("banners") val banners: List<SlideDto>,
    @SerializedName("restaurants") val restaurants: List<RestaurantRefDto>,
)
data class RestaurantRefDto(@SerializedName("id") val id: String, @SerializedName("name") val name: String)
data class DishDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("priceSom") val priceSom: Int,
    @SerializedName("category") val category: String?,
    @SerializedName("isAvailable") val isAvailable: Boolean,
)
data class PromoDto(
    @SerializedName("id") val id: String,
    @SerializedName("title") val title: String,
    @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("maxFreePerOrder") val maxFreePerOrder: Int?,
    @SerializedName("restaurantId") val restaurantId: String,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("productIds") val productIds: List<String>,
    /** The restaurant's dishes to pick from. */
    @SerializedName("dishes") val dishes: List<DishDto>,
)
data class SlideDto(
    @SerializedName("id") val id: String,
    @SerializedName("title") val title: String,
    @SerializedName("position") val position: Int,
    @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("restaurantId") val restaurantId: String?,
    @SerializedName("restaurantName") val restaurantName: String?,
    @SerializedName("promotionId") val promotionId: String?,
    @SerializedName("promotionTitle") val promotionTitle: String?,
    @SerializedName("hasImage") val hasImage: Boolean,
    @SerializedName("imageVersion") val imageVersion: Int?,
    /** Customers see it right now. */
    @SerializedName("live") val live: Boolean,
    /** The parts of the moving slide (2026-12-23); all null from an older server. */
    @SerializedName("headline") val headline: String? = null,
    @SerializedName("subline") val subline: String? = null,
    @SerializedName("tone") val tone: String? = null,
    @SerializedName("productId") val productId: String? = null,
    @SerializedName("productName") val productName: String? = null,
    @SerializedName("cutoutVersion") val cutoutVersion: Int? = null,
)
data class SlideDishesResponse(@SerializedName("dishes") val dishes: List<DishDto>)
data class CreatePromoRequest(@SerializedName("restaurantId") val restaurantId: String, @SerializedName("title") val title: String)
/** Only the fields that are set are sent (Gson skips nulls). maxFreePerOrder 0 removes the cap. */
data class PatchPromoRequest(
    @SerializedName("isActive") val isActive: Boolean? = null,
    @SerializedName("maxFreePerOrder") val maxFreePerOrder: Int? = null,
    @SerializedName("productIds") val productIds: List<String>? = null,
)
data class CreateSlideRequest(
    @SerializedName("title") val title: String,
    @SerializedName("restaurantId") val restaurantId: String? = null,
    @SerializedName("promotionId") val promotionId: String? = null,
)
data class PatchSlideRequest(
    @SerializedName("title") val title: String? = null,
    @SerializedName("isActive") val isActive: Boolean? = null,
    @SerializedName("position") val position: Int? = null,
    @SerializedName("headline") val headline: String? = null,
    @SerializedName("subline") val subline: String? = null,
    @SerializedName("tone") val tone: String? = null,
    /** "" = no dish (Gson leaves nulls out). */
    @SerializedName("productId") val productId: String? = null,
)
data class CreatedResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("id") val id: String)

/** A5a: the daily payout report (read only). payableSom = collected - commission - refunds; it can be negative. */
data class PayoutRestaurantDto(
    @SerializedName("restaurantId") val restaurantId: String, @SerializedName("name") val name: String, @SerializedName("orders") val orders: Int,
    @SerializedName("collectedSom") val collectedSom: Long, @SerializedName("commissionSom") val commissionSom: Long, @SerializedName("refundsSom") val refundsSom: Long,
    @SerializedName("payableSom") val payableSom: Long, @SerializedName("withOpenTicket") val withOpenTicket: Int = 0,
    @SerializedName("paid") val paid: PaidDto? = null,
    @SerializedName("phone") val phone: String? = null,
    /** The restaurant's own approved cards (last four digits), newest first: where the transfer goes. Null from an older server. */
    @SerializedName("cardsLast4") val cardsLast4: List<String>? = null,
    /** The card attached for transfers, all 16 digits: copied into the bank app. */
    @SerializedName("payoutCard") val payoutCard: String? = null,
)
data class PayoutCardRequest(@SerializedName("number") val number: String)
data class PayoutCardResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("number") val number: String = "")
/** The administrator's own mark "I transferred it" (the app never moves money). */
data class PaidDto(@SerializedName("amountSom") val amountSom: Long, @SerializedName("at") val at: String)
data class PaidResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("amountSom") val amountSom: Long = 0)
data class PaidRequest(@SerializedName("expectedSom") val expectedSom: Long, @SerializedName("note") val note: String? = null)
data class PayoutDayDto(@SerializedName("date") val date: String, @SerializedName("restaurants") val restaurants: List<PayoutRestaurantDto>, @SerializedName("totalPayableSom") val totalPayableSom: Long)
data class InProgressDto(@SerializedName("restaurantId") val restaurantId: String, @SerializedName("name") val name: String, @SerializedName("orders") val orders: Int, @SerializedName("amountSom") val amountSom: Long)
data class PayoutsResponse(@SerializedName("days") val days: List<PayoutDayDto>, @SerializedName("inProgress") val inProgress: List<InProgressDto>, @SerializedName("generatedAt") val generatedAt: String)
data class PayoutOrderDto(
    @SerializedName("code") val code: String, @SerializedName("at") val at: String, @SerializedName("collectedSom") val collectedSom: Long,
    @SerializedName("commissionSom") val commissionSom: Long, @SerializedName("openTicket") val openTicket: Boolean = false,
)
data class PayoutRefundDto(
    @SerializedName("number") val number: Int, @SerializedName("orderCode") val orderCode: String, @SerializedName("at") val at: String,
    @SerializedName("amountSom") val amountSom: Long, @SerializedName("status") val status: String,
)
data class PayoutDetailDto(
    @SerializedName("date") val date: String, @SerializedName("restaurantId") val restaurantId: String, @SerializedName("name") val name: String,
    @SerializedName("orders") val orders: List<PayoutOrderDto>, @SerializedName("refunds") val refunds: List<PayoutRefundDto>,
    @SerializedName("collectedSom") val collectedSom: Long = 0, @SerializedName("commissionSom") val commissionSom: Long = 0,
    @SerializedName("refundsSom") val refundsSom: Long = 0, @SerializedName("payableSom") val payableSom: Long = 0,
    @SerializedName("paid") val paid: PaidDto? = null, @SerializedName("phone") val phone: String? = null, @SerializedName("cardsLast4") val cardsLast4: List<String>? = null,
    @SerializedName("payoutCard") val payoutCard: String? = null,
)

/** A5b: customers with strikes or blocks. 1 active strike = no cash, 5 = blocked; an administrator can also block by hand. */
data class StandingDto(
    @SerializedName("strikes") val strikes: Int, @SerializedName("cashAllowed") val cashAllowed: Boolean,
    @SerializedName("blocked") val blocked: Boolean, @SerializedName("manuallyBlocked") val manuallyBlocked: Boolean,
)
data class CustomerRowDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String? = null, @SerializedName("phone") val phone: String? = null,
    @SerializedName("telegramUserId") val telegramUserId: String? = null, @SerializedName("strikes") val strikes: Int,
    @SerializedName("cashAllowed") val cashAllowed: Boolean, @SerializedName("blocked") val blocked: Boolean,
    @SerializedName("manuallyBlocked") val manuallyBlocked: Boolean, @SerializedName("lastStrikeAt") val lastStrikeAt: String? = null,
)
data class CustomersResponse(@SerializedName("customers") val customers: List<CustomerRowDto>)
data class StrikeLineDto(
    @SerializedName("id") val id: String, @SerializedName("source") val source: String, @SerializedName("reportedBy") val reportedBy: String,
    @SerializedName("note") val note: String, @SerializedName("createdAt") val createdAt: String, @SerializedName("orderCode") val orderCode: String? = null,
    @SerializedName("revokedAt") val revokedAt: String? = null, @SerializedName("revokedBy") val revokedBy: String? = null,
    @SerializedName("revokeNote") val revokeNote: String? = null,
)
data class RecentOrderDto(
    @SerializedName("code") val code: String, @SerializedName("status") val status: String, @SerializedName("totalSom") val totalSom: Long,
    @SerializedName("at") val at: String, @SerializedName("payment") val payment: String? = null,
)
data class CustomerDetailDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String? = null, @SerializedName("phone") val phone: String? = null,
    @SerializedName("telegramUserId") val telegramUserId: String? = null, @SerializedName("strikes") val strikes: Int,
    @SerializedName("cashAllowed") val cashAllowed: Boolean, @SerializedName("blocked") val blocked: Boolean,
    @SerializedName("manuallyBlocked") val manuallyBlocked: Boolean, @SerializedName("lastStrikeAt") val lastStrikeAt: String? = null,
    @SerializedName("blockNote") val blockNote: String? = null, @SerializedName("blockedAt") val blockedAt: String? = null,
    @SerializedName("strikeLines") val strikeLines: List<StrikeLineDto> = emptyList(), @SerializedName("recentOrders") val recentOrders: List<RecentOrderDto> = emptyList(),
)
data class NoteRequest(@SerializedName("note") val note: String)
/** A strike may name the order the customer did not receive (the public order code); the server checks it is this customer's. */
data class StrikeRequest(@SerializedName("note") val note: String, @SerializedName("orderCode") val orderCode: String? = null)
data class StandingResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("standing") val standing: StandingDto)

data class CountSumDto(@SerializedName("count") val count: Int, @SerializedName("amountSom") val amountSom: Long)
data class StatementDto(
    @SerializedName("restaurantId") val restaurantId: String,
    @SerializedName("name") val name: String,
    @SerializedName("due") val due: CountSumDto,
    @SerializedName("held") val held: CountSumDto,
    @SerializedName("current") val current: CountSumDto,
    @SerializedName("phone") val phone: String? = null,
)
data class StatementsResponse(@SerializedName("statements") val statements: List<StatementDto>)
data class SettleRequest(@SerializedName("expectedCount") val expectedCount: Int, @SerializedName("expectedSom") val expectedSom: Long, @SerializedName("note") val note: String)
data class SettleResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("settlementNumber") val settlementNumber: Int, @SerializedName("count") val count: Int, @SerializedName("amountSom") val amountSom: Long)

/** Severity names as the backend sends them. */
object Severity {
    const val CRITICAL = "CRITICAL"
    const val HIGH = "HIGH"
    const val MEDIUM = "MEDIUM"
}

/** Landmarks (Boshqaruv > Joylar): named places customers and taxi drivers orient by. */
data class LandmarkDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String, @SerializedName("kind") val kind: String,
    @SerializedName("lat") val lat: Double, @SerializedName("lng") val lng: Double, @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("createdAt") val createdAt: String,
)
data class LandmarksResponse(@SerializedName("landmarks") val landmarks: List<LandmarkDto>, @SerializedName("kinds") val kinds: List<String>)
data class CreateLandmarkRequest(
    @SerializedName("name") val name: String, @SerializedName("kind") val kind: String,
    @SerializedName("lat") val lat: Double, @SerializedName("lng") val lng: Double,
)
data class PatchLandmarkRequest(
    @SerializedName("name") val name: String? = null, @SerializedName("kind") val kind: String? = null,
    @SerializedName("lat") val lat: Double? = null, @SerializedName("lng") val lng: Double? = null, @SerializedName("isActive") val isActive: Boolean? = null,
)

// ---- DS Kuryer K1 (src/modules/courier/admin-routes.ts): couriers, zones, the price table, restaurant points, settings ----

data class CourierRowDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String, @SerializedName("phone") val phone: String,
    /** FOOT / BIKE / MOTO / CAR */
    @SerializedName("transport") val transport: String, @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("vehicleModel") val vehicleModel: String? = null,
    @SerializedName("vehicleColor") val vehicleColor: String? = null,
    @SerializedName("vehiclePlate") val vehiclePlate: String? = null,
    @SerializedName("driverPhotoUrl") val driverPhotoUrl: String? = null,
    @SerializedName("vehiclePhotoUrl") val vehiclePhotoUrl: String? = null,
    /** null = the default limit from the courier settings. */
    @SerializedName("cashLimitSom") val cashLimitSom: Long?,
    @SerializedName("effectiveCashLimitSom") val effectiveCashLimitSom: Long,
    @SerializedName("isOnline") val isOnline: Boolean = false,
    /** The courier app's last call; null = never signed in. */
    @SerializedName("lastSeenAt") val lastSeenAt: String?,
    @SerializedName("createdAt") val createdAt: String,
    /** K8: null = not blocked; year 2100 = until an admin lifts it. */
    @SerializedName("blockedUntil") val blockedUntil: String? = null,
    /** K8: warnings of the last 30 days that are not revoked. */
    @SerializedName("activeStrikes") val activeStrikes: Int = 0,
    /** K8: why the system switched duty off (MISSED_OFFERS | SILENT | BLOCKED); null while on duty. */
    @SerializedName("dutyOffReason") val dutyOffReason: String? = null,
    /** K8: the last time the phone reported a mock (fake) location. */
    @SerializedName("mockSeenAt") val mockSeenAt: String? = null,
)
data class CouriersResponse(@SerializedName("couriers") val couriers: List<CourierRowDto>, val testOrdersEnabled: Boolean = false)
data class CreateCourierRequest(
    @SerializedName("name") val name: String, @SerializedName("phone") val phone: String, @SerializedName("transport") val transport: String,
    @SerializedName("cashLimitSom") val cashLimitSom: Long? = null,
    @SerializedName("vehicleModel") val vehicleModel: String? = null,
    @SerializedName("vehicleColor") val vehicleColor: String? = null,
    @SerializedName("vehiclePlate") val vehiclePlate: String? = null,
)
data class CourierPhotoResponse(@SerializedName("ok") val ok: Boolean, @SerializedName("version") val version: Int, @SerializedName("photoUrl") val photoUrl: String? = null)
/** The one-time password of a new courier or a reset. It is never shown again. */
data class CourierCredentialResponse(
    @SerializedName("ok") val ok: Boolean, @SerializedName("name") val name: String, @SerializedName("phone") val phone: String,
    @SerializedName("password") val password: String,
)
data class CourierResponse(@SerializedName("courier") val courier: CourierRowDto)

data class ZoneDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String, @SerializedName("isActive") val isActive: Boolean,
    /** [[lat, lng], ...] without the closing point. */
    @SerializedName("polygon") val polygon: List<List<Double>>,
    @SerializedName("updatedAt") val updatedAt: String,
)
data class ZonePriceDto(@SerializedName("fromZoneId") val fromZoneId: String, @SerializedName("toZoneId") val toZoneId: String, @SerializedName("priceSom") val priceSom: Long)
data class ZoneBoardResponse(
    @SerializedName("zones") val zones: List<ZoneDto>, @SerializedName("prices") val prices: List<ZonePriceDto>,
    /** Pairs of active zone ids whose areas overlap (should stay empty: the server refuses new overlaps). */
    @SerializedName("overlaps") val overlaps: List<List<String>>,
)
data class ZoneResponse(@SerializedName("zone") val zone: ZoneDto)
/** [changed] has no @SerializedName on purpose (the field name is the JSON name; data classes are kept by proguard-rules.pro). */
data class ChangedResponse(@SerializedName("ok") val ok: Boolean, val changed: Int)

data class RestaurantPointDto(
    @SerializedName("id") val id: String, @SerializedName("name") val name: String,
    @SerializedName("lat") val lat: Double?, @SerializedName("lng") val lng: Double?, @SerializedName("pickupAddress") val pickupAddress: String?,
)
data class RestaurantPointsResponse(@SerializedName("restaurants") val restaurants: List<RestaurantPointDto>)
data class RestaurantPointResponse(@SerializedName("restaurant") val restaurant: RestaurantPointDto)

/** ok = true: priceSom/dsShareSom/courierSom are set; ok = false: [reason] says why no courier price comes out. */
data class CourierQuoteDto(
    @SerializedName("ok") val ok: Boolean, @SerializedName("reason") val reason: String? = null,
    @SerializedName("priceSom") val priceSom: Long? = null, @SerializedName("dsShareSom") val dsShareSom: Long? = null,
    @SerializedName("courierSom") val courierSom: Long? = null,
    @SerializedName("fromZoneId") val fromZoneId: String? = null, @SerializedName("toZoneId") val toZoneId: String? = null,
)
/** [roadM] and [inside] (the customer is in the centre) come with the km tariff; null = switched off or an older server. */
data class CourierQuoteResponse(
    @SerializedName("quote") val quote: CourierQuoteDto,
    @SerializedName("roadM") val roadM: Int? = null, @SerializedName("inside") val inside: Boolean? = null,
)

data class KmTariffDto(
    @SerializedName("enabled") val enabled: Boolean,
    @SerializedName("insideSom") val insideSom: Long, @SerializedName("outsideSom") val outsideSom: Long, @SerializedName("minSom") val minSom: Long,
    /** 0 = no limit. */
    @SerializedName("courierMaxM") val courierMaxM: Int,
)
data class KmTariffResponse(@SerializedName("tariff") val tariff: KmTariffDto)
data class KmTariffPatch(
    @SerializedName("enabled") val enabled: Boolean? = null,
    @SerializedName("insideSom") val insideSom: Long? = null, @SerializedName("outsideSom") val outsideSom: Long? = null, @SerializedName("minSom") val minSom: Long? = null,
    @SerializedName("courierMaxM") val courierMaxM: Int? = null,
)

data class CourierSettingsDto(
    @SerializedName("modeEnabled") val modeEnabled: Boolean, @SerializedName("taxiBackup") val taxiBackup: Boolean,
    @SerializedName("sharePercent") val sharePercent: Int,
    /** ACCEPTED (the restaurant accepted the order) or READY (the food is ready). */
    @SerializedName("offerAt") val offerAt: String,
    @SerializedName("defaultCashLimitSom") val defaultCashLimitSom: Long,
)
data class CourierSettingsResponse(@SerializedName("settings") val settings: CourierSettingsDto)
data class CourierSettingsPatch(
    @SerializedName("modeEnabled") val modeEnabled: Boolean? = null, @SerializedName("taxiBackup") val taxiBackup: Boolean? = null,
    @SerializedName("sharePercent") val sharePercent: Int? = null, @SerializedName("offerAt") val offerAt: String? = null,
    @SerializedName("defaultCashLimitSom") val defaultCashLimitSom: Long? = null,
)

// ---- DS Kuryer K5 (src/modules/courier/admin-routes.ts): courier money ledger, cash handover, payout, taxi fallbacks, bulk platform cards ----

data class CourierBalanceDto(
    @SerializedName("earnedTodaySom") val earnedTodaySom: Long = 0,
    @SerializedName("cashFoodHeldSom") val cashFoodHeldSom: Long = 0,
    @SerializedName("dsShareDebtSom") val dsShareDebtSom: Long = 0,
    @SerializedName("cashHeldTotalSom") val cashHeldTotalSom: Long = 0,
    @SerializedName("cardEarningDueSom") val cardEarningDueSom: Long = 0,
    @SerializedName("netPayoutDueSom") val netPayoutDueSom: Long = 0,
    @SerializedName("cashLimitSom") val cashLimitSom: Long = 0,
    @SerializedName("cashBlocked") val cashBlocked: Boolean = false,
)
data class CourierMoneyRowDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("phone") val phone: String,
    @SerializedName("isActive") val isActive: Boolean,
    @SerializedName("balance") val balance: CourierBalanceDto,
)
data class CourierMoneyTotalsDto(
    @SerializedName("cashFoodHeldSom") val cashFoodHeldSom: Long = 0,
    @SerializedName("dsShareDebtSom") val dsShareDebtSom: Long = 0,
    @SerializedName("cashHeldTotalSom") val cashHeldTotalSom: Long = 0,
    @SerializedName("netPayoutDueSom") val netPayoutDueSom: Long = 0,
    @SerializedName("taxiFallbackUnsettledCount") val taxiFallbackUnsettledCount: Int = 0,
    @SerializedName("taxiFallbackTotalLossSom") val taxiFallbackTotalLossSom: Long = 0,
)
data class CourierTaxiFallbackDto(
    @SerializedName("id") val id: String,
    @SerializedName("deliveryId") val deliveryId: String,
    @SerializedName("orderCode") val orderCode: String,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("customerPaidFeeSom") val customerPaidFeeSom: Long,
    @SerializedName("actualTaxiSom") val actualTaxiSom: Long?,
    @SerializedName("dsLossSom") val dsLossSom: Long?,
    @SerializedName("paidAt") val paidAt: String?,
    @SerializedName("note") val note: String?,
    @SerializedName("createdAt") val createdAt: String,
)
data class CourierMoneyResponse(
    @SerializedName("couriers") val couriers: List<CourierMoneyRowDto>,
    @SerializedName("totals") val totals: CourierMoneyTotalsDto,
    @SerializedName("taxiFallbacks") val taxiFallbacks: List<CourierTaxiFallbackDto>,
    @SerializedName("generatedAt") val generatedAt: String,
)
data class CourierHandoverRequest(@SerializedName("amountSom") val amountSom: Long, @SerializedName("note") val note: String? = null)
data class CourierHandoverResponse(
    @SerializedName("ok") val ok: Boolean, @SerializedName("courierName") val courierName: String,
    @SerializedName("amountSom") val amountSom: Long, @SerializedName("balanceAfter") val balanceAfter: CourierBalanceDto,
)
data class CourierPayoutRequest(@SerializedName("expectedSom") val expectedSom: Long, @SerializedName("note") val note: String? = null)
data class CourierPayoutResponse(
    @SerializedName("ok") val ok: Boolean, @SerializedName("courierName") val courierName: String,
    @SerializedName("payoutSom") val payoutSom: Long, @SerializedName("balanceAfter") val balanceAfter: CourierBalanceDto,
)
data class CourierTaxiFallbackSettleRequest(@SerializedName("actualTaxiSom") val actualTaxiSom: Long, @SerializedName("note") val note: String? = null)
data class CourierTaxiFallbackSettleResponse(
    @SerializedName("ok") val ok: Boolean, @SerializedName("id") val id: String,
    @SerializedName("actualTaxiSom") val actualTaxiSom: Long?, @SerializedName("dsLossSom") val dsLossSom: Long?,
)
data class SwitchedRestaurantDto(@SerializedName("id") val id: String, @SerializedName("slug") val slug: String, @SerializedName("name") val name: String)
data class SkippedRestaurantDto(
    @SerializedName("id") val id: String, @SerializedName("slug") val slug: String, @SerializedName("name") val name: String,
    @SerializedName("openPayments") val openPayments: Int,
)
data class BulkPlatformCardsResponse(
    @SerializedName("ok") val ok: Boolean,
    val switched: List<SwitchedRestaurantDto>,
    @SerializedName("alreadyOn") val alreadyOn: Int,
    @SerializedName("skipped") val skipped: List<SkippedRestaurantDto>,
)

// ---- DS Kuryer deliveries + staging test orders ----

data class CourierDeliveryRestaurantDto(val id: String, val name: String)
data class CourierDeliveryTargetDto(val addressText: String, val phone: String?)
data class CourierDeliveryCourierDto(val id: String, val name: String, val phone: String)
data class CourierDeliveryRowDto(
    val id: String,
    val orderId: String,
    val orderCode: String,
    val orderStatus: String,
    val status: String,
    val roundNo: Int,
    val searchStartedAt: String,
    val assignedAt: String?,
    val pickedUpAt: String?,
    val deliveredAt: String?,
    val deliveryFeeSom: Long,
    val dsShareSom: Long,
    val suspiciousDelivery: Boolean,
    val deliveredDistanceM: Int?,
    val paymentMethod: String = "CARD",
    val foodTotalSom: Long = 0,
    val isTest: Boolean = false,
    val restaurant: CourierDeliveryRestaurantDto,
    val delivery: CourierDeliveryTargetDto,
    val courier: CourierDeliveryCourierDto?,
    // K8 watchdog and route summary.
    val courierLastLocationAt: String? = null,
    val silentAlertedAt: String? = null,
    val silentEscalatedAt: String? = null,
    val lateAlertedAt: String? = null,
    val lostAt: String? = null,
    val lostDebtSom: Long? = null,
    val mockDetected: Boolean = false,
    val customerDisputeAt: String? = null,
    val transport: String? = null,
    val stats: CourierDeliveryStatsDto? = null,
)
/** K8: the delivery's route summary, computed 2 minutes after it closed. */
data class CourierDeliveryStatsDto(
    val toRestaurantDistanceM: Int?, val toCustomerDistanceM: Int?, val toRestaurantSec: Int?, val toCustomerSec: Int?,
    val avgSpeedKmh: Double?, val maxSpeedKmh: Double?, val maxGapSec: Int?, val trackPoints: Int?,
)
/** K8: "Kuryer yöqoldi". debtSom null = the server's default (card order: the food total; cash: 0). */
data class MarkLostRequest(val redispatch: Boolean, val debtSom: Long? = null, val note: String? = null)
data class MarkLostResponse(
    val changed: Boolean, val outcome: String, val orderCode: String, val courierName: String,
    val debtSom: Long, val redispatched: Boolean, val strikeText: String,
)
data class CourierStrikeDto(
    val id: String, val kind: String, val label: String, val note: String?, val deliveryId: String?, val orderCode: String?,
    val createdBy: String, val createdAt: String, val revokedAt: String?, val active: Boolean,
)
data class CourierStrikesResponse(val strikes: List<CourierStrikeDto>, val activeStrikes: Int, val blockedUntil: String?, val blocked: Boolean)
data class AddStrikeRequest(val kind: String, val deliveryId: String? = null, val note: String? = null)
data class AddStrikeResponse(val created: Boolean, val activeStrikes: Int, val level: String, val blockedUntil: String?)
data class ChangedFlagResponse(val changed: Boolean)
data class CourierStatsGroupDto(
    val fromZoneId: String, val toZoneId: String, val transport: String, val deliveries: Int,
    val medianToRestaurantMin: Double?, val medianToCustomerMin: Double?, val medianDistanceM: Double?, val medianSpeedKmh: Double?,
)
data class CourierStatsCourierDto(
    val courierId: String, val name: String, val deliveries: Int, val lost: Int, val noShow: Int, val suspicious: Int, val disputes: Int,
    val medianToCustomerMin: Double?, val medianSpeedKmh: Double?,
)
data class CourierStatsResponse(
    val days: Int, val deliveries: Int, val zones: Map<String, String>, val groups: List<CourierStatsGroupDto>, val couriers: List<CourierStatsCourierDto>,
)
/** K8 (owner 2026-12-05): Kuryerlar > Xarita: where every courier is, what he carries, his account and DS's share he owes. */
data class CourierBoardResponse(val serverNow: String, val totals: CourierBoardTotalsDto, val couriers: List<BoardCourierDto>, val zones: List<BoardZoneDto>)
data class CourierBoardTotalsDto(
    val couriers: Int, val onDuty: Int, val delivering: Int, val activeOrders: Int,
    val cardEarningDueSom: Long, val dsShareDebtSom: Long, val netPayoutDueSom: Long, val earnedTodaySom: Long,
)
data class BoardCourierDto(
    val id: String, val name: String, val phone: String, val transport: String, val isActive: Boolean,
    /** DELIVERING | ONLINE | GPS_STALE | OFF | BLOCKED */
    val state: String,
    val dutyOffReason: String?, val blockedUntil: String?,
    /** null = off duty without an order (the place is not shown) or no GPS yet. */
    val position: BoardPointDto?,
    val active: List<BoardActiveDto>, val activeCount: Int, val money: BoardMoneyDto,
)
data class BoardPointDto(val lat: Double, val lng: Double, val at: String, val ageSec: Long)
data class BoardActiveDto(val deliveryId: String, val orderCode: String, val status: String, val restaurantName: String)
/** cardEarningDueSom = on his account (DS owes him), dsShareDebtSom = DS's share he owes, netPayoutDueSom = what DS transfers. */
data class BoardMoneyDto(val cardEarningDueSom: Long, val dsShareDebtSom: Long, val netPayoutDueSom: Long, val cashFoodHeldSom: Long, val earnedTodaySom: Long)
data class BoardZoneDto(val id: String, val name: String, val polygon: List<List<Double>>)
data class CourierDeliveriesResponse(val deliveries: List<CourierDeliveryRowDto>, val testOrdersEnabled: Boolean = false)
data class CourierAssignRequest(val courierId: String)
data class CourierAssignResponse(val changed: Boolean, val deliveryId: String, val courierId: String, val courierName: String, val orderCode: String)
data class CreateCourierTestOrderRequest(
    val paymentMethod: String,
    val restaurantId: String? = null,
    val totalSom: Long? = null,
    val deliveryFeeSom: Long? = null,
    val courierId: String? = null,
)
data class CreateCourierTestOrderResponse(
    val ok: Boolean,
    val orderId: String,
    val orderCode: String,
    val deliveryId: String,
    val deliveryStatus: String,
    val paymentMethod: String,
    val totalSom: Long,
    val deliveryFeeSom: Long,
    val dsShareSom: Long,
    val restaurantName: String,
    @SerializedName("offeredToName") val offeredToName: String?,
)

// ---- Stage B: Admin Reports ----

data class AdminReportResponse(
    @SerializedName("range") val range: ReportRangeDto,
    @SerializedName("previousRange") val previousRange: ReportPrevRangeDto?,
    @SerializedName("restaurantsFilter") val restaurantsFilter: List<ReportRestaurantOptionDto>,
    @SerializedName("summary") val summary: ReportSummaryDto,
    @SerializedName("compare") val compare: ReportCompareDto?,
    @SerializedName("cancelReasons") val cancelReasons: List<ReportCancelReasonDto>,
    @SerializedName("restaurants") val restaurants: List<ReportRestaurantRowDto>,
    @SerializedName("byHour") val byHour: List<ReportHourBucketDto>,
    @SerializedName("byDay") val byDay: List<ReportDayBucketDto>,
    @SerializedName("topDishes") val topDishes: List<ReportTopDishDto>,
    @SerializedName("delivery") val delivery: ReportDeliveryDto,
    @SerializedName("customers") val customers: ReportCustomersDto,
    @SerializedName("generatedAt") val generatedAt: String,
)

data class ReportRangeDto(
    @SerializedName("all") val all: Boolean,
    @SerializedName("from") val from: String?,
    @SerializedName("to") val to: String?,
    @SerializedName("days") val days: Int?,
    @SerializedName("restaurantId") val restaurantId: String?,
)

data class ReportPrevRangeDto(
    @SerializedName("from") val from: String,
    @SerializedName("to") val to: String,
)

data class ReportRestaurantOptionDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
)

data class ReportSummaryDto(
    @SerializedName("total") val total: Int,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("cancelled") val cancelled: Int,
    @SerializedName("inProgress") val inProgress: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
    @SerializedName("dsShareSom") val dsShareSom: Long,
    @SerializedName("cardSom") val cardSom: Long,
    @SerializedName("cashSom") val cashSom: Long,
    @SerializedName("cardOrders") val cardOrders: Int,
    @SerializedName("cashOrders") val cashOrders: Int,
    @SerializedName("avgCheckSom") val avgCheckSom: Long,
)

data class ReportCompareDto(
    @SerializedName("totalPct") val totalPct: Int?,
    @SerializedName("deliveredPct") val deliveredPct: Int?,
    @SerializedName("revenuePct") val revenuePct: Int?,
    @SerializedName("dsSharePct") val dsSharePct: Int?,
    @SerializedName("avgCheckPct") val avgCheckPct: Int?,
    @SerializedName("prevDelivered") val prevDelivered: Int,
    @SerializedName("prevRevenueSom") val prevRevenueSom: Long,
)

data class ReportCancelReasonDto(
    @SerializedName("key") val key: String,
    @SerializedName("label") val label: String,
    @SerializedName("count") val count: Int,
)

data class ReportRestaurantRowDto(
    @SerializedName("restaurantId") val restaurantId: String,
    @SerializedName("name") val name: String,
    @SerializedName("total") val total: Int,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("cancelled") val cancelled: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
    @SerializedName("dsShareSom") val dsShareSom: Long,
    @SerializedName("avgPrepMinutes") val avgPrepMinutes: Int?,
)

data class ReportHourBucketDto(
    @SerializedName("hour") val hour: Int,
    @SerializedName("total") val total: Int,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
)

data class ReportDayBucketDto(
    @SerializedName("date") val date: String,
    @SerializedName("total") val total: Int,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("cancelled") val cancelled: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
    @SerializedName("dsShareSom") val dsShareSom: Long,
)

data class ReportTopDishDto(
    @SerializedName("name") val name: String,
    @SerializedName("restaurantName") val restaurantName: String,
    @SerializedName("quantity") val quantity: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
)

data class ReportDeliveryDto(
    @SerializedName("avgDeliveryMinutes") val avgDeliveryMinutes: Int?,
    @SerializedName("modes") val modes: List<ReportDeliveryModeDto>,
)

data class ReportDeliveryModeDto(
    @SerializedName("mode") val mode: String,
    @SerializedName("total") val total: Int,
    @SerializedName("delivered") val delivered: Int,
    @SerializedName("revenueSom") val revenueSom: Long,
    @SerializedName("avgMinutes") val avgMinutes: Int?,
)

data class ReportCustomersDto(
    @SerializedName("unique") val unique: Int,
    @SerializedName("newCount") val newCount: Int,
    @SerializedName("returningCount") val returningCount: Int,
)
