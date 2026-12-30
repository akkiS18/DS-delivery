package com.dsdelivery.restaurant.ui.screens.products.form

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.SaleHours
import com.dsdelivery.restaurant.data.model.canHaveHours
import com.dsdelivery.restaurant.data.repository.RestaurantRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ProductFormViewModel(
    private val slug: String,
    private val productId: String?,
    private val repository: RestaurantRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        ProductFormUiState(
            slug = slug,
            productId = productId,
            isEditMode = productId != null
        )
    )
    val uiState: StateFlow<ProductFormUiState> = _uiState.asStateFlow()

    init {
        loadInitialData()
    }

    fun loadInitialData() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingProduct = true, errorMessage = null, isVersionConflict = false) }

            // 1. Load categories
            when (val catResult = repository.getCategories()) {
                is Resource.Success -> {
                    _uiState.update { it.copy(categories = catResult.data) }
                }
                is Resource.Error -> {
                    _uiState.update { it.copy(errorMessage = catResult.message) }
                }
                Resource.Loading -> {}
            }

            // 2. If editing, load the product to get latest version
            if (productId != null) {
                when (val prodResult = repository.getProducts(includeArchived = false)) {
                    is Resource.Success -> {
                        val product = prodResult.data.find { it.id == productId }
                        if (product != null) {
                            _uiState.update { current ->
                                current.copy(
                                    isLoadingProduct = false,
                                    name = product.name,
                                    priceInput = product.priceSom.toString(),
                                    description = product.description ?: "",
                                    categoryId = product.categoryId,
                                    isAvailable = product.isAvailable,
                                    savedPriceSom = product.priceSom,
                                    savedAvailable = product.isAvailable,
                                    saleHours = product.saleHours,
                                    savedSaleHours = product.saleHours,
                                    hoursAllowed = product.canHaveHours,
                                    soldByWeight = product.soldByWeight.takeIf { !product.isPackaging },
                                    minGrams = product.minGrams,
                                    imageUrl = repository.absoluteUrl(product.imageUrl),
                                    version = product.version
                                )
                            }
                        } else {
                            _uiState.update {
                                it.copy(
                                    isLoadingProduct = false,
                                    errorMessage = "Mahsulot serverda topilmadi yoki arxivlangan."
                                )
                            }
                        }
                    }
                    is Resource.Error -> {
                        _uiState.update {
                            it.copy(
                                isLoadingProduct = false,
                                errorMessage = prodResult.message
                            )
                        }
                    }
                    Resource.Loading -> {}
                }
            } else {
                _uiState.update {
                    it.copy(
                        isLoadingProduct = false,
                        soldByWeight = it.soldByWeight ?: false,
                        categoryId = it.categoryId ?: it.categories.firstOrNull()?.id
                    )
                }
            }
        }
    }

    fun onNameChange(name: String) {
        _uiState.update { it.copy(name = name, nameError = null) }
    }

    fun onPriceChange(price: String) {
        val filtered = price.filter { it.isDigit() }
        _uiState.update { it.copy(priceInput = filtered, priceError = null) }
    }

    fun onDescriptionChange(desc: String) {
        if (desc.length <= 1000) {
            _uiState.update { it.copy(description = desc) }
        }
    }

    fun onCategoryChange(categoryId: String?) {
        _uiState.update { it.copy(categoryId = categoryId) }
    }

    fun onAvailabilityChange(isAvailable: Boolean) {
        _uiState.update { it.copy(isAvailable = isAvailable) }
    }

    fun onWeightChange(on: Boolean) = _uiState.update { it.copy(soldByWeight = on) }

    fun onMinGramsChange(grams: Int) = _uiState.update { it.copy(minGrams = grams) }

    fun showHours(show: Boolean) = _uiState.update { it.copy(showHoursSheet = show) }

    fun onHoursPicked(hours: SaleHours?) = _uiState.update { it.copy(saleHours = hours, showHoursSheet = false) }

    /** The dish form and its two switches are separate requests; each saved part is remembered, so a retry repeats only what failed. */
    private suspend fun saveExtras(saved: Product, s: ProductFormUiState): Resource<Product> {
        _uiState.update { it.copy(version = saved.version, savedPriceSom = saved.priceSom) }
        var last = saved
        if (s.isAvailable != s.savedAvailable) when (val r = repository.updateProductAvailability(last.id, s.isAvailable, last.version)) {
            is Resource.Success -> { last = r.data; _uiState.update { it.copy(version = last.version, savedAvailable = s.isAvailable) } }
            else -> return r
        }
        if (s.saleHours != s.savedSaleHours) when (val r = repository.setSaleHours(listOf(last.id), s.saleHours)) {
            is Resource.Success -> { last = r.data.firstOrNull { it.id == last.id } ?: last; _uiState.update { it.copy(version = last.version, savedSaleHours = s.saleHours) } }
            is Resource.Error -> return r
            Resource.Loading -> {}
        }
        return Resource.Success(last)
    }

    /** A photo was picked (and already shrunk). Editing a dish: upload now. Creating one: keep it until the dish exists. */
    fun onImagePicked(jpeg: ByteArray) {
        val current = _uiState.value
        if (current.imageBusy) return
        if (!current.isEditMode || current.productId == null) {
            _uiState.update { it.copy(pendingImage = jpeg, imageNotice = null) }
            return
        }
        _uiState.update { it.copy(imageBusy = true, imageNotice = null) }
        viewModelScope.launch {
            when (val r = repository.uploadProductImage(current.productId, jpeg)) {
                is Resource.Success -> _uiState.update { it.copy(imageBusy = false, imageUrl = repository.absoluteUrl(r.data), pendingImage = null) }
                is Resource.Error -> _uiState.update { it.copy(imageBusy = false, imageNotice = r.message) }
                Resource.Loading -> {}
            }
        }
    }

    fun onImageRemoved() {
        val current = _uiState.value
        if (current.imageBusy) return
        if (current.pendingImage != null) {
            _uiState.update { it.copy(pendingImage = null, imageNotice = null) }
            return
        }
        if (!current.isEditMode || current.productId == null) return
        _uiState.update { it.copy(imageBusy = true, imageNotice = null) }
        viewModelScope.launch {
            when (val r = repository.deleteProductImage(current.productId)) {
                is Resource.Success -> _uiState.update { it.copy(imageBusy = false, imageUrl = null) }
                is Resource.Error -> _uiState.update { it.copy(imageBusy = false, imageNotice = r.message) }
                Resource.Loading -> {}
            }
        }
    }

    fun onImageProblem(message: String) {
        _uiState.update { it.copy(imageNotice = message) }
    }

    private fun validate(): Boolean {
        val current = _uiState.value
        var isValid = true

        val trimmedName = current.name.trim()
        if (trimmedName.length < 2 || trimmedName.length > 100) {
            _uiState.update {
                it.copy(nameError = "Mahsulot nomi 2 tadan 100 tagacha belgidan iborat bo‘lishi shart")
            }
            isValid = false
        }

        val price = current.priceInput.toIntOrNull()
        if (price == null || price < 100 || price > 100_000_000) {
            _uiState.update {
                it.copy(priceError = "Narx 100 dan 100 000 000 so‘mgacha bo‘lishi kerak")
            }
            isValid = false
        }

        return isValid
    }

    // --- Real Stage 5B Server Save ---
    fun saveProduct(onSuccess: () -> Unit) {
        if (!validate()) return

        val current = _uiState.value
        val name = current.name.trim()
        val price = current.priceInput.toInt()
        val description = current.description.trim().ifBlank { null }
        val categoryId = current.categoryId
        val isAvailable = current.isAvailable

        viewModelScope.launch {
            _uiState.update { it.copy(isSubmitting = true, errorMessage = null, isVersionConflict = false) }

            val result = if (current.isEditMode) {
                repository.updateProduct(
                    id = current.productId!!,
                    name = name,
                    priceSom = price,
                    description = description,
                    categoryId = categoryId,
                    version = current.version,
                    soldByWeight = current.soldByWeight,
                    minGrams = current.minGrams.takeIf { current.soldByWeight == true }
                ).let { if (it is Resource.Success) saveExtras(it.data, current) else it }
            } else {
                repository.createProduct(
                    name = name,
                    priceSom = price,
                    description = description,
                    categoryId = categoryId,
                    isAvailable = isAvailable,
                    soldByWeight = true.takeIf { current.soldByWeight == true }, // left out otherwise: an older server refuses unknown keys
                    minGrams = current.minGrams.takeIf { current.soldByWeight == true }
                )
            }

            when (result) {
                is Resource.Success -> {
                    val pending = current.pendingImage
                    val created = result.data
                    if (!current.isEditMode && pending != null) {
                        // The dish exists now; send the photo. If that fails the dish is kept and the screen turns into its edit form,
                        // so a retry uploads the photo and can never create a second dish.
                        when (val up = repository.uploadProductImage(created.id, pending)) {
                            is Resource.Success -> {
                                _uiState.update { it.copy(isSubmitting = false) }
                                onSuccess()
                            }
                            is Resource.Error -> _uiState.update {
                                it.copy(
                                    isSubmitting = false, isEditMode = true, productId = created.id, version = created.version,
                                    imageNotice = "Taom saqlandi, lekin rasm yuklanmadi: ${up.message}. Rasmni qayta tanlang."
                                )
                            }
                            Resource.Loading -> {}
                        }
                    } else {
                        _uiState.update { it.copy(isSubmitting = false) }
                        onSuccess()
                    }
                }
                is Resource.Error -> {
                    val isConflict = result.message.contains("VERSION_CONFLICT")
                    _uiState.update {
                        it.copy(
                            isSubmitting = false,
                            errorMessage = result.message,
                            isVersionConflict = isConflict
                        )
                    }
                }
                Resource.Loading -> {}
            }
        }
    }

    fun dismissError() {
        _uiState.update { it.copy(errorMessage = null, isVersionConflict = false) }
    }
}
