package com.dsdelivery.taxi.data

import com.google.gson.annotations.SerializedName

// Mirrors src/modules/taxi-app (backend). Only the fields the app uses.

data class LoginRequest(
    @SerializedName("login") val login: String,
    @SerializedName("password") val password: String
)

data class CompanyDto(
    @SerializedName("id") val id: String,
    @SerializedName("name") val name: String,
    @SerializedName("login") val login: String
)

data class LoginResponse(
    @SerializedName("accessToken") val accessToken: String,
    @SerializedName("expiresAt") val expiresAt: String,
    @SerializedName("company") val company: CompanyDto
)

data class RestaurantInfo(
    @SerializedName("name") val name: String,
    @SerializedName("address") val address: String?,
    @SerializedName("phone") val phone: String?
)

data class DeliveryInfo(
    @SerializedName("address") val address: String,
    @SerializedName("lat") val lat: Double?,
    @SerializedName("lng") val lng: Double?,
    @SerializedName("customerPhone") val customerPhone: String?
)

data class FoodInfo(
    @SerializedName("ready") val ready: Boolean,
    @SerializedName("status") val status: String,
    @SerializedName("prepMinutes") val prepMinutes: Int?,
    @SerializedName("estimatedReadyAt") val estimatedReadyAt: String?,
    @SerializedName("readyAt") val readyAt: String?,
    @SerializedName("totalSom") val totalSom: Int
)

/** How the food is paid. CASH: the driver pays the restaurant [payRestaurantSom] at pickup and collects it from the customer. CARD: already paid. */
data class PaymentInfo(
    @SerializedName("method") val method: String,
    @SerializedName("payRestaurantSom") val payRestaurantSom: Int,
    /** The customer's card already paid for the way: DS pays the driver. */
    @SerializedName("dsPaysTaxi") val dsPaysTaxi: Boolean = false
)

/**
 * The way by the km tariff. [som] null = no price is known (the operator names it). [address] is the customer's address without the price and
 * distance lines that delivery.address carries for older apps.
 */
data class FareInfo(
    @SerializedName("som") val som: Int?,
    @SerializedName("roadM") val roadM: Int?,
    /** CUSTOMER (to the driver, at the door) or DS. */
    @SerializedName("paidBy") val paidBy: String,
    @SerializedName("address") val address: String
)

/** One taxi request. [actions] is decided by the server (what this company may press now). */
data class RequestDto(
    @SerializedName("id") val id: String,
    @SerializedName("orderCode") val orderCode: String,
    @SerializedName("status") val status: String,
    @SerializedName("attention") val attention: Boolean,
    @SerializedName("createdAt") val createdAt: String,
    @SerializedName("sentAt") val sentAt: String?,
    @SerializedName("answerBy") val answerBy: String?,
    @SerializedName("updatedAt") val updatedAt: String,
    @SerializedName("deliveredAt") val deliveredAt: String?,
    @SerializedName("isTest") val isTest: Boolean,
    @SerializedName("restaurant") val restaurant: RestaurantInfo,
    @SerializedName("delivery") val delivery: DeliveryInfo,
    @SerializedName("food") val food: FoodInfo,
    /** Absent from an older server. */
    @SerializedName("payment") val payment: PaymentInfo? = null,
    @SerializedName("actions") val actions: List<String>,
    @SerializedName("deliverBlockedReason") val deliverBlockedReason: String?,
    /** "Yetib keldi" may be pressed now (tells the customer; not a delivery). Absent from an older server. */
    @SerializedName("canArrive") val canArrive: Boolean = false,
    @SerializedName("arrivedAt") val arrivedAt: String? = null,
    /** Absent from an older server. */
    @SerializedName("fare") val fare: FareInfo? = null
)

data class RequestsResponse(
    @SerializedName("serverNow") val serverNow: String,
    @SerializedName("company") val company: CompanyDto,
    @SerializedName("active") val active: List<RequestDto>,
    @SerializedName("history") val history: List<RequestDto>
)

data class ActionRequest(@SerializedName("action") val action: String)

data class ActionResponse(
    @SerializedName("changed") val changed: Boolean,
    @SerializedName("finalStatus") val finalStatus: String,
    @SerializedName("fallbackCompany") val fallbackCompany: String?,
    @SerializedName("request") val request: RequestDto?
)

data class ApiErrorBody(
    @SerializedName("error") val error: String?,
    @SerializedName("message") val message: String?,
    @SerializedName("retryAfterSeconds") val retryAfterSeconds: Int?
)

/** What an operator can press. The wire names are the backend's. */
object Action {
    const val ACCEPT = "ACCEPT"
    const val SENT = "SENT"
    const val NO_TAXI = "NO_TAXI"
    const val DELIVERED = "DELIVERED"
    const val ARRIVED = "ARRIVED"
}
