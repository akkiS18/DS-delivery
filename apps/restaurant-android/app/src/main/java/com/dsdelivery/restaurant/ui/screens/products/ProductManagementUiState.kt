package com.dsdelivery.restaurant.ui.screens.products

import com.dsdelivery.restaurant.data.model.Category
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.Restaurant
import com.dsdelivery.restaurant.data.model.SaleAction

/** How to take the last switch back: a temporary decision, or the plain switch off ([action] null). */
data class SaleUndo(val productId: String, val action: SaleAction?)

data class ProductManagementUiState(
    val slug: String,
    val isLoading: Boolean = true,
    val isActionLoading: Boolean = false,
    val restaurant: Restaurant? = null,
    val categories: List<Category> = emptyList(),
    val products: List<Product> = emptyList(),
    val selectedCategoryId: String? = null,
    val searchQuery: String = "",
    val showCategoryDialog: Boolean = false,
    val categoryErrorMessage: String? = null,
    val productToDelete: Product? = null,
    val versionConflictProduct: Product? = null,
    val errorMessage: String? = null,
    val infoMessage: String? = null,
    /** Second line of the message, and the way back for it ("Bekor qilish"). */
    val infoUndo: SaleUndo? = null,
    /** The switch of this dish was turned off: ask for how long. */
    val switchingOff: Product? = null,
    /** Not null while dishes are being marked for common sale hours. */
    val hoursSelection: Set<String>? = null
) {
    val filteredProducts: List<Product>
        get() = products
            .filter { product ->
                val matchesCategory = selectedCategoryId == null || product.categoryId == selectedCategoryId
                val matchesSearch = searchQuery.isBlank() || product.name.contains(searchQuery, ignoreCase = true) || (product.description?.contains(searchQuery, ignoreCase = true) == true)
                matchesCategory && matchesSearch
            }
}
