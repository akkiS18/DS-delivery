package com.dsdelivery.restaurant.data.model

import java.text.NumberFormat
import java.util.Locale

data class Product(
    val id: String,
    val name: String,
    val description: String?,
    val priceSom: Int,
    val imageUrl: String?,
    val categoryId: String?,
    val isAvailable: Boolean = true,
    val archivedAt: String? = null,
    val version: Int = 1,
    val isPackaging: Boolean = false,
    /** The weekly sale hours; null = whenever the restaurant is open. */
    val saleHours: SaleHours? = null,
    /** On sale now or not, as the server computed it; null = an older server without sale hours. */
    val sale: SaleState? = null,
    /** Sold by weight: [priceSom] is the price of 1 kg, the customer picks grams (from [minGrams]) or a sum. Null = an older server. */
    val soldByWeight: Boolean? = null,
    val minGrams: Int = 100
) {
    val formattedPrice: String
        get() {
            val formatter = NumberFormat.getNumberInstance(Locale("uz", "UZ"))
            return "${formatter.format(priceSom)} so‘m"
        }

    val isArchived: Boolean
        get() = archivedAt != null
}

data class RestaurantMenu(
    val restaurant: Restaurant,
    val categories: List<Category>,
    val products: List<Product>
)
