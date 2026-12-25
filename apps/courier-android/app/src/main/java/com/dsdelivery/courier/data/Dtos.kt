package com.dsdelivery.courier.data

import com.google.gson.annotations.SerializedName

// Mirrors src/modules/courier/routes.ts & runtime.ts.

data class LoginRequest(
    @SerializedName("phone") val phone: String,
    @SerializedName("password") val password: String,
)

data class CourierDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("phone") val phone: String,
    @SerializedName("transport") val transport: String,
)

data class LoginResponse(
    @SerializedName("accessToken") val accessToken: String,
    @SerializedName("expiresAt") val expiresAt: String,
    @SerializedName("courier") val courier: CourierDto,
)

data class MapLinksDto(
    @SerializedName("yandex") val yandex: String,
    @SerializedName("google") val google: String,
)

data class PaymentInfo(
    @SerializedName("method") val method: String,
    @SerializedName("foodTotalSom") val foodTotalSom: Int,
    @SerializedName("collectFromCustomerSom") val collectFromCustomerSom: Int,
    @SerializedName("payToRestaurantSom") val payToRestaurantSom: Int = 0,
)

data class RestaurantInfo(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("address") val address: String?,
    @SerializedName("phone") val phone: String?,
    @SerializedName("lat") val lat: Double?,
    @SerializedName("lng") val lng: Double?,
    @SerializedName("map") val map: MapLinksDto?,
)

data class DeliveryInfo(
    @SerializedName("address") val address: String,
    @SerializedName("lat") val lat: Double?,
    @SerializedName("lng") val lng: Double?,
    @SerializedName("customerPhone") val customerPhone: String? = null,
    @SerializedName("map") val map: MapLinksDto?,
    /** Metres by car from the restaurant to the customer. Null when it cannot be measured, or on an older server. */
    @SerializedName("roadM") val roadM: Int? = null,
)

data class FoodInfo(
    @SerializedName("ready") val ready: Boolean,
    @SerializedName("status") val status: String,
    @SerializedName("readyAt") val readyAt: String?,
    @SerializedName("totalSom") val totalSom: Int,
)

data class OfferDto(
    @SerializedName("id") val id: String,
    @SerializedName("deliveryId") val deliveryId: String,
    @SerializedName("orderCode") val orderCode: String,
    @SerializedName("attemptNo") val attemptNo: Int,
    @SerializedName("roundNo") val roundNo: Int,
    @SerializedName("offeredAt") val offeredAt: String,
    @SerializedName("expiresAt") val expiresAt: String,
    @SerializedName("distanceM") val distanceM: Int?,
    @SerializedName("deliveryFeeSom") val deliveryFeeSom: Int,
    @SerializedName("dsShareSom") val dsShareSom: Int,
    @SerializedName("courierSom") val courierSom: Int,
    @SerializedName("payment") val payment: PaymentInfo,
    @SerializedName("restaurant") val restaurant: RestaurantInfo,
    @SerializedName("delivery") val delivery: DeliveryInfo,
    @SerializedName("food") val food: FoodInfo,
)

data class DeliveryDto(
    @SerializedName("id") val id: String,
    @SerializedName("orderCode") val orderCode: String,
    @SerializedName("status") val status: String,
    @SerializedName("assignedAt") val assignedAt: String?,
    @SerializedName("pickedUpAt") val pickedUpAt: String?,
    @SerializedName("arrivedAt") val arrivedAt: String?,
    @SerializedName("noShowAvailableAt") val noShowAvailableAt: String?,
    @SerializedName("deliveredAt") val deliveredAt: String?,
    @SerializedName("noShowAt") val noShowAt: String?,
    @SerializedName("deliveryFeeSom") val deliveryFeeSom: Int,
    @SerializedName("dsShareSom") val dsShareSom: Int,
    @SerializedName("courierSom") val courierSom: Int,
    @SerializedName("suspiciousDelivery") val suspiciousDelivery: Boolean,
    @SerializedName("deliveredDistanceM") val deliveredDistanceM: Int?,
    @SerializedName("isTest") val isTest: Boolean,
    @SerializedName("payment") val payment: PaymentInfo,
    @SerializedName("restaurant") val restaurant: RestaurantInfo,
    @SerializedName("delivery") val delivery: DeliveryInfo,
    @SerializedName("food") val food: FoodInfo,
    @SerializedName("actions") val actions: List<String>,
    @SerializedName("deliverBlockedReason") val deliverBlockedReason: String?,
    /** The restaurant has three digits to tell: ask for them at "Taomni oldim". */
    @SerializedName("handoverCodeNeeded") val handoverCodeNeeded: Boolean = false,
    /** "Manzil o'zgardi" may be offered; false on an older server. */
    @SerializedName("canChangeAddress") val canChangeAddress: Boolean = false,
)

data class BalanceDto(
    @SerializedName("earnedTodaySom") val earnedTodaySom: Int,
    @SerializedName("cashFoodHeldSom") val cashFoodHeldSom: Int,
    @SerializedName("dsShareDebtSom") val dsShareDebtSom: Int,
    @SerializedName("cashHeldTotalSom") val cashHeldTotalSom: Int,
    @SerializedName("cardEarningDueSom") val cardEarningDueSom: Int,
    @SerializedName("netPayoutDueSom") val netPayoutDueSom: Int,
    @SerializedName("cashLimitSom") val cashLimitSom: Int,
    @SerializedName("cashBlocked") val cashBlocked: Boolean,
)

data class CourierStateResponse(
    @SerializedName("serverNow") val serverNow: String,
    @SerializedName("courier") val courier: CourierDto,
    @SerializedName("online") val online: Boolean,
    @SerializedName("effectiveOnline") val effectiveOnline: Boolean,
    @SerializedName("lastLocationAt") val lastLocationAt: String?,
    @SerializedName("offer") val offer: OfferDto?,
    @SerializedName("activeDeliveries") val activeDeliveries: List<DeliveryDto>,
    @SerializedName("history") val history: List<DeliveryDto>,
    @SerializedName("balance") val balance: BalanceDto,
    /** K8: null on an older server. */
    @SerializedName("duty") val duty: DutyInfo? = null,
)

/** K8: why the system switched duty off (MISSED_OFFERS | SILENT | BLOCKED), the block end, strikes of the last 30 days. */
data class DutyInfo(
    @SerializedName("offReason") val offReason: String?,
    @SerializedName("blockedUntil") val blockedUntil: String?,
    @SerializedName("activeStrikes") val activeStrikes: Int = 0,
)

data class DutyRequest(
    @SerializedName("online") val online: Boolean,
    @SerializedName("lat") val lat: Double? = null,
    @SerializedName("lng") val lng: Double? = null,
)

data class DutyResponse(
    @SerializedName("online") val online: Boolean,
    @SerializedName("effectiveOnline") val effectiveOnline: Boolean,
    @SerializedName("lastLocationAt") val lastLocationAt: String?,
)

data class LocationRequest(
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double,
    @SerializedName("heading") val heading: Float? = null,
    /** K8: sent only when the phone marks the fix as coming from a mock-location app. */
    @SerializedName("mock") val mock: Boolean? = null,
)

data class OptionalLocationRequest(
    @SerializedName("lat") val lat: Double? = null,
    @SerializedName("lng") val lng: Double? = null,
    @SerializedName("mock") val mock: Boolean? = null,
    /** Only for picked-up: the restaurant's three digits; null = without a code. */
    @SerializedName("code") val code: String? = null,
)

/** K8: one GPS point of the route, recorded on the phone while carrying an order (also without internet). */
data class TrackPointDto(
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double,
    @SerializedName("at") val at: Long,
    @SerializedName("accuracy") val accuracy: Float? = null,
    @SerializedName("speed") val speed: Float? = null,
    @SerializedName("heading") val heading: Float? = null,
    @SerializedName("mock") val mock: Boolean? = null,
)

data class TrackRequest(
    @SerializedName("points") val points: List<TrackPointDto>,
)

data class TrackResponse(
    @SerializedName("accepted") val accepted: Int,
    @SerializedName("dropped") val dropped: Int,
    @SerializedName("mock") val mock: Boolean,
)

data class PlaceRequest(
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double,
)

data class NewAddressRequest(
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double,
    /** The price the courier read out to the customer; the server refuses when it is no longer the price. */
    @SerializedName("expectedSom") val expectedSom: Int,
    @SerializedName("note") val note: String? = null,
)

/** What the way to a new address costs. [arrived]: the old address was already reached, so its price stays and the extra road is added. */
data class AddressPriceDto(
    @SerializedName("oldSom") val oldSom: Int?,
    @SerializedName("newSom") val newSom: Int,
    @SerializedName("arrived") val arrived: Boolean,
    @SerializedName("roadM") val roadM: Int,
    @SerializedName("collectSom") val collectSom: Int,
)

data class LandmarkDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("kind") val kind: String,
    @SerializedName("lat") val lat: Double,
    @SerializedName("lng") val lng: Double,
)

data class LandmarksResponse(
    @SerializedName("landmarks") val landmarks: List<LandmarkDto>,
)

data class ApiErrorBody(
    @SerializedName("error") val error: String?,
    @SerializedName("message") val message: String?,
    @SerializedName("retryAfterSeconds") val retryAfterSeconds: Int?,
    @SerializedName("remainingSeconds") val remainingSeconds: Int?,
    @SerializedName("distanceM") val distanceM: Int?,
    @SerializedName("blockedUntil") val blockedUntil: String? = null,
)

object DeliveryAction {
    const val PICKED_UP = "PICKED_UP"
    const val ARRIVED = "ARRIVED"
    const val DELIVERED = "DELIVERED"
    const val NO_SHOW = "NO_SHOW"
}
