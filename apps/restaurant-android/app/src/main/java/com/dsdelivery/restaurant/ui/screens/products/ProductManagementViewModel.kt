package com.dsdelivery.restaurant.ui.screens.products

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.dsdelivery.restaurant.data.model.Category
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.DishStatus
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.SaleAction
import com.dsdelivery.restaurant.data.model.SaleHours
import com.dsdelivery.restaurant.data.model.SaleHoursText
import com.dsdelivery.restaurant.data.model.canHaveHours
import com.dsdelivery.restaurant.data.model.onSale
import com.dsdelivery.restaurant.data.model.status
import com.dsdelivery.restaurant.data.model.statusDetail
import com.dsdelivery.restaurant.data.model.statusTitle
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ProductManagementViewModel(
    private val slug: String,
    private val repository: RestaurantRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        ProductManagementUiState(
            slug = slug,
            restaurant = repository.getSessionRestaurant()
        )
    )
    val uiState: StateFlow<ProductManagementUiState> = _uiState.asStateFlow()

    init {
        loadData()
    }

    /** `silent` (pull-down, returning to the app) keeps the current list on screen instead of replacing it with a spinner. */
    fun loadData(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) _uiState.update { it.copy(isLoading = true, errorMessage = null) }

            // 1. Fetch real products from server
            val productsResult = repository.getProducts(includeArchived = false)

            // 2. Fetch real categories from server
            val categoriesResult = repository.getCategories()

            if (productsResult is Resource.Success && categoriesResult is Resource.Success) {
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        products = productsResult.data,
                        categories = categoriesResult.data,
                        errorMessage = null,
                        versionConflictProduct = null
                    )
                }
                scheduleSaleReload()
            } else {
                val error = when {
                    productsResult is Resource.Error -> productsResult.message
                    categoriesResult is Resource.Error -> categoriesResult.message
                    else -> "Ma‘lumotlarni yuklab bo‘lmadi"
                }
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        errorMessage = error
                    )
                }
            }
        }
    }

    fun selectCategory(categoryId: String?) {
        _uiState.update { it.copy(selectedCategoryId = categoryId) }
    }

    fun onSearchQueryChange(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
    }

    // --- On sale or not (docs/PLAN_DISH_SCHEDULE.md) ---
    /** The switch of a dish. Turning it off asks for how long; containers and an older server know only the plain switch. */
    fun toggleAvailability(product: Product) {
        when {
            !product.canHaveHours -> saleChange(product) { repository.updateProductAvailability(product.id, !product.isAvailable, product.version) }
            product.onSale -> _uiState.update { it.copy(switchingOff = product) }
            // "Hozir yoqish": inside its hours this is the plain "on", outside them the server ends it by itself.
            else -> saleChange(product, undo = SaleUndo(product.id, when (product.status) {
                DishStatus.WAITING -> SaleAction.CLEAR
                DishStatus.SOLD_OUT -> SaleAction.SOLD_OUT_TODAY
                else -> null
            })) { repository.setSaleOverride(product.id, SaleAction.ON_NOW) }
        }
    }

    fun dismissSwitchOff() = _uiState.update { it.copy(switchingOff = null) }

    fun switchOff(todayOnly: Boolean) {
        val product = _uiState.value.switchingOff ?: return
        dismissSwitchOff()
        val undo = SaleUndo(product.id, if (product.sale?.forced == true || !todayOnly) SaleAction.ON_NOW else SaleAction.CLEAR)
        saleChange(product, undo) {
            if (todayOnly) repository.setSaleOverride(product.id, SaleAction.SOLD_OUT_TODAY)
            else repository.updateProductAvailability(product.id, false, product.version)
        }
    }

    fun undoSale(undo: SaleUndo) {
        val product = _uiState.value.products.find { it.id == undo.productId } ?: return
        saleChange(product) {
            if (undo.action == null) repository.updateProductAvailability(product.id, false, product.version) else repository.setSaleOverride(product.id, undo.action)
        }
    }

    private fun saleChange(product: Product, undo: SaleUndo? = null, call: suspend () -> Resource<Product>) {
        if (_uiState.value.isActionLoading) return
        _uiState.update { it.copy(isActionLoading = true, infoMessage = null, infoUndo = null) }
        viewModelScope.launch {
            when (val result = call()) {
                is Resource.Success -> {
                    val p = result.data
                    _uiState.update { s ->
                        s.copy(isActionLoading = false, products = s.products.map { if (it.id == p.id) p else it }, infoUndo = undo,
                            infoMessage = listOfNotNull("${p.name}: ${p.statusTitle.lowercase()}", p.statusDetail).joinToString("\n"))
                    }
                    scheduleSaleReload()
                }
                is Resource.Error -> _uiState.update {
                    it.copy(isActionLoading = false, errorMessage = result.message, versionConflictProduct = if (result.message.contains("VERSION_CONFLICT")) product else null)
                }
                Resource.Loading -> {}
            }
        }
    }

    private var saleReload: Job? = null

    /** A dish starts or ends by itself at its hour: the list is read again right then, by the server's countdown and not the phone's clock. */
    private fun scheduleSaleReload() {
        saleReload?.cancel()
        val seconds = _uiState.value.products.mapNotNull { it.sale?.changeInSeconds }.minOrNull() ?: return
        saleReload = viewModelScope.launch { delay((seconds + 1) * 1000L); loadData(silent = true) }
    }

    fun startHoursSelection() = _uiState.update { it.copy(hoursSelection = emptySet()) }
    fun selectForHours(ids: Set<String>) = _uiState.update { it.copy(hoursSelection = ids) }
    fun closeHoursSelection() = _uiState.update { it.copy(hoursSelection = null) }

    fun saveHours(hours: SaleHours?) {
        val ids = _uiState.value.hoursSelection.orEmpty().toList()
        if (ids.isEmpty() || _uiState.value.isActionLoading) return
        _uiState.update { it.copy(isActionLoading = true) }
        viewModelScope.launch {
            when (val result = repository.setSaleHours(ids, hours)) {
                is Resource.Success -> {
                    val changed = result.data.associateBy { it.id }
                    _uiState.update { s ->
                        s.copy(isActionLoading = false, hoursSelection = null, products = s.products.map { changed[it.id] ?: it }, infoUndo = null,
                            infoMessage = "${ids.size} ta taom: ${SaleHoursText.sentence(hours).lowercase()}")
                    }
                    scheduleSaleReload()
                }
                is Resource.Error -> _uiState.update { it.copy(isActionLoading = false, infoMessage = result.message, infoUndo = null) }
                Resource.Loading -> {}
            }
        }
    }

    // --- Product Archive / Delete (Stage 5B) ---
    fun setProductToDelete(product: Product?) {
        _uiState.update { it.copy(productToDelete = product) }
    }

    fun confirmDeleteProduct() {
        val product = _uiState.value.productToDelete ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isActionLoading = true, productToDelete = null) }
            val result = repository.deleteProduct(product.id)
            when (result) {
                is Resource.Success -> {
                    val current = _uiState.value.products.toMutableList()
                    current.removeAll { it.id == product.id }
                    _uiState.update {
                        it.copy(
                            isActionLoading = false,
                            products = current,
                            infoMessage = "\"${product.name}\" muvaffaqiyatli arxivlandi"
                        )
                    }
                    // Refresh data after mutation
                    loadData()
                }
                is Resource.Error -> {
                    _uiState.update {
                        it.copy(
                            isActionLoading = false,
                            errorMessage = result.message
                        )
                    }
                }
                Resource.Loading -> {}
            }
        }
    }

    // --- Category Management (Stage 5B) ---
    fun showCategoryDialog(show: Boolean) {
        _uiState.update { it.copy(showCategoryDialog = show, categoryErrorMessage = null) }
    }

    fun addCategory(name: String, position: Int?) {
        viewModelScope.launch {
            _uiState.update { it.copy(isActionLoading = true, categoryErrorMessage = null) }
            val result = repository.createCategory(name = name, position = position)
            when (result) {
                is Resource.Success -> {
                    _uiState.update { it.copy(isActionLoading = false) }
                    // Refresh categories
                    refreshCategories()
                }
                is Resource.Error -> {
                    _uiState.update {
                        it.copy(
                            isActionLoading = false,
                            categoryErrorMessage = result.message
                        )
                    }
                }
                Resource.Loading -> {}
            }
        }
    }

    fun editCategory(id: String, name: String, position: Int, version: Int) {
        viewModelScope.launch {
            _uiState.update { it.copy(isActionLoading = true, categoryErrorMessage = null) }
            val result = repository.updateCategory(id, name, position, version)
            when (result) {
                is Resource.Success -> {
                    _uiState.update { it.copy(isActionLoading = false) }
                    refreshCategories()
                }
                is Resource.Error -> {
                    _uiState.update {
                        it.copy(
                            isActionLoading = false,
                            categoryErrorMessage = result.message
                        )
                    }
                }
                Resource.Loading -> {}
            }
        }
    }

    fun deleteCategory(id: String, reassignTo: String?) {
        viewModelScope.launch {
            _uiState.update { it.copy(isActionLoading = true, categoryErrorMessage = null) }
            val result = repository.deleteCategory(id, reassignTo)
            when (result) {
                is Resource.Success -> {
                    _uiState.update { it.copy(isActionLoading = false) }
                    // Reassignment affects products and categories, reload both
                    loadData()
                }
                is Resource.Error -> {
                    _uiState.update {
                        it.copy(
                            isActionLoading = false,
                            categoryErrorMessage = result.message
                        )
                    }
                }
                Resource.Loading -> {}
            }
        }
    }

    /** A photo for a category (the customer menu opens on a grid of categories). The app has already shrunk it. */
    fun setCategoryPhoto(id: String, jpeg: ByteArray) {
        viewModelScope.launch {
            _uiState.update { it.copy(isActionLoading = true, categoryErrorMessage = null) }
            when (val result = repository.uploadCategoryImage(id, jpeg)) {
                is Resource.Success -> { _uiState.update { it.copy(isActionLoading = false) }; refreshCategories() }
                is Resource.Error -> _uiState.update { it.copy(isActionLoading = false, categoryErrorMessage = result.message) }
                Resource.Loading -> {}
            }
        }
    }

    fun removeCategoryPhoto(id: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(isActionLoading = true, categoryErrorMessage = null) }
            when (val result = repository.deleteCategoryImage(id)) {
                is Resource.Success -> { _uiState.update { it.copy(isActionLoading = false) }; refreshCategories() }
                is Resource.Error -> _uiState.update { it.copy(isActionLoading = false, categoryErrorMessage = result.message) }
                Resource.Loading -> {}
            }
        }
    }

    fun categoryPhotoProblem(message: String) {
        _uiState.update { it.copy(categoryErrorMessage = message) }
    }

    private suspend fun refreshCategories() {
        when (val result = repository.getCategories()) {
            is Resource.Success -> {
                _uiState.update { it.copy(categories = result.data, categoryErrorMessage = null) }
            }
            is Resource.Error -> {
                _uiState.update { it.copy(categoryErrorMessage = result.message) }
            }
            Resource.Loading -> {}
        }
    }

    // --- Logout ---
    fun logout(onLoggedOut: () -> Unit) {
        viewModelScope.launch {
            repository.logout()
            onLoggedOut()
        }
    }

    fun dismissInfoMessage() {
        _uiState.update { it.copy(infoMessage = null, infoUndo = null) }
    }

    fun dismissErrorMessage() {
        _uiState.update { it.copy(errorMessage = null, versionConflictProduct = null) }
    }
}
