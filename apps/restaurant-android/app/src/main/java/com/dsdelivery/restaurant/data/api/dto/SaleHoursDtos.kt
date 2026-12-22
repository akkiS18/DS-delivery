package com.dsdelivery.restaurant.data.api.dto

import com.dsdelivery.restaurant.data.model.SaleHours
import com.dsdelivery.restaurant.data.model.SaleNext
import com.dsdelivery.restaurant.data.model.SaleRange
import com.dsdelivery.restaurant.data.model.SaleState
import com.google.gson.TypeAdapter
import com.google.gson.annotations.JsonAdapter
import com.google.gson.annotations.SerializedName
import com.google.gson.stream.JsonReader
import com.google.gson.stream.JsonWriter

data class SaleRangeDto(
    @SerializedName("days") val days: List<Int>,
    @SerializedName("from") val from: String,
    @SerializedName("to") val to: String
)

data class SaleHoursDto(@SerializedName("ranges") val ranges: List<SaleRangeDto>) {
    fun toDomain() = SaleHours(ranges.map { SaleRange(it.days, it.from, it.to) })
}

fun SaleHours.toDto() = SaleHoursDto(ranges.map { SaleRangeDto(it.days, it.from, it.to) })

data class SaleNextDto(
    @SerializedName("dayOffset") val dayOffset: Int,
    @SerializedName("dayOfWeek") val dayOfWeek: Int,
    @SerializedName("time") val time: String
)

data class SaleStateDto(
    @SerializedName("onSale") val onSale: Boolean,
    @SerializedName("reason") val reason: String? = null,
    @SerializedName("next") val next: SaleNextDto? = null,
    @SerializedName("forced") val forced: Boolean = false,
    @SerializedName("changeInSeconds") val changeInSeconds: Int? = null
) {
    fun toDomain() = SaleState(onSale, reason, next?.let { SaleNext(it.dayOffset, it.dayOfWeek, it.time) }, forced, changeInSeconds)
}

/** The same hours for one or many dishes; `saleHours` null removes them and must be sent as an explicit null. */
@JsonAdapter(SetSaleHoursRequestAdapter::class)
data class SetSaleHoursRequestDto(val productIds: List<String>, val saleHours: SaleHoursDto?)

class SetSaleHoursRequestAdapter : TypeAdapter<SetSaleHoursRequestDto>() {
    override fun write(out: JsonWriter, value: SetSaleHoursRequestDto?) {
        if (value == null) {
            out.nullValue()
            return
        }
        val previous = out.serializeNulls
        out.serializeNulls = true
        try {
            out.beginObject()
            out.name("productIds").beginArray()
            value.productIds.forEach { out.value(it) }
            out.endArray()
            out.name("saleHours")
            if (value.saleHours == null) {
                out.nullValue()
            } else {
                out.beginObject().name("ranges").beginArray()
                value.saleHours.ranges.forEach { r ->
                    out.beginObject().name("days").beginArray()
                    r.days.forEach { out.value(it.toLong()) }
                    out.endArray().name("from").value(r.from).name("to").value(r.to).endObject()
                }
                out.endArray().endObject()
            }
            out.endObject()
        } finally {
            out.serializeNulls = previous
        }
    }

    override fun read(reader: JsonReader): SetSaleHoursRequestDto =
        throw UnsupportedOperationException("SetSaleHoursRequestDto is request-only")
}

/** SOLD_OUT_TODAY ("Bugun tugadi"), ON_NOW ("Hozir yoqish") or CLEAR (back to its own hours). The server decides until when. */
data class SaleOverrideRequestDto(@SerializedName("action") val action: String)
