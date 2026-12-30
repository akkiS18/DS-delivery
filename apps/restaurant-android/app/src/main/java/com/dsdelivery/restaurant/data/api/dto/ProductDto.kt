package com.dsdelivery.restaurant.data.api.dto

import com.google.gson.annotations.SerializedName

data class ProductDto(
    @SerializedName("id")
    val id: String,
    @SerializedName("name")
    val name: String,
    @SerializedName("description")
    val description: String? = null,
    @SerializedName("priceSom")
    val priceSom: Int,
    @SerializedName("imageUrl")
    val imageUrl: String? = null,
    @SerializedName("categoryId")
    val categoryId: String? = null,
    @SerializedName("isAvailable")
    val isAvailable: Boolean = true,
    @SerializedName("archivedAt")
    val archivedAt: String? = null,
    @SerializedName("version")
    val version: Int = 1,
    @SerializedName("createdAt")
    val createdAt: String? = null,
    @SerializedName("updatedAt")
    val updatedAt: String? = null,
    @SerializedName("isPackaging")
    val isPackaging: Boolean = false,
    @SerializedName("saleHours")
    val saleHours: SaleHoursDto? = null,
    @SerializedName("saleState")
    val saleState: SaleStateDto? = null,
    // null = an older server that knows nothing of weights
    @SerializedName("soldByWeight")
    val soldByWeight: Boolean? = null,
    @SerializedName("minGrams")
    val minGrams: Int? = null
)

/** The answer to a dish-photo upload: the new versioned (relative) URL. */
data class ProductImageResponseDto(
    @SerializedName("version") val version: Int,
    @SerializedName("imageUrl") val imageUrl: String
)

data class ProductsResponseDto(
    @SerializedName("products")
    val products: List<ProductDto>
)
