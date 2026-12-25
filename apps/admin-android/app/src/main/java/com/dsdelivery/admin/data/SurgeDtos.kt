package com.dsdelivery.admin.data

import com.google.gson.annotations.SerializedName

/** "Ortiqça yuklama" (src/modules/courier/surge.ts): the delivery price raised by a percent for a while, with the reason the customer reads. */
data class SurgeDto(
    @SerializedName("percent") val percent: Int,
    /** LOAD | FUEL | WEATHER */
    @SerializedName("reason") val reason: String,
    /** 1H | 3H | DAY | MANUAL */
    @SerializedName("term") val term: String,
    @SerializedName("since") val since: String,
    /** null = until an administrator switches it off. */
    @SerializedName("until") val until: String?,
)
data class SurgeResponse(@SerializedName("surge") val surge: SurgeDto?)
data class SurgeChoice(@SerializedName("percent") val percent: Int, @SerializedName("reason") val reason: String, @SerializedName("term") val term: String)
