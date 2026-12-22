package com.dsdelivery.restaurant.data.api.dto

import com.google.gson.annotations.SerializedName

/** GET /restaurant/missed-orders: orders the restaurant lost by itself. Unknown reasons are shown as "Boshqa sabab". */
data class MissedReportDto(
    @SerializedName("lostSom") val lostSom: Int = 0,
    @SerializedName("lostCount") val lostCount: Int = 0,
    @SerializedName("acceptedCount") val acceptedCount: Int = 0,
    @SerializedName("reasons") val reasons: List<MissedReasonDto>? = null,
    @SerializedName("offline") val offline: MissedOfflineDto? = null,
    @SerializedName("orders") val orders: List<MissedOrderDto>? = null
)

data class MissedReasonDto(@SerializedName("reason") val reason: String, @SerializedName("count") val count: Int)

/** So many of the unanswered orders came while no phone of the restaurant was connected. */
data class MissedOfflineDto(@SerializedName("count") val count: Int, @SerializedName("range") val range: MissedRangeDto? = null)

data class MissedRangeDto(@SerializedName("from") val from: String, @SerializedName("to") val to: String)

data class MissedOrderDto(
    @SerializedName("id") val id: String,
    @SerializedName("code") val code: String,
    @SerializedName("createdAt") val createdAt: String,
    @SerializedName("totalSom") val totalSom: Int,
    @SerializedName("reason") val reason: String
)
