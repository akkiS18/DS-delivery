package com.dsdelivery.restaurant.ui.screens.products.form

import androidx.compose.material3.HorizontalDivider
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import com.dsdelivery.restaurant.data.model.SaleHoursText
import com.dsdelivery.restaurant.ui.screens.products.SaleHoursSheet
import com.dsdelivery.restaurant.ui.screens.manager.LocalManagerCode
import com.dsdelivery.restaurant.ui.screens.manager.ManagerArea
import com.dsdelivery.restaurant.ui.screens.manager.run
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.rememberCoroutineScope
import coil.compose.AsyncImage
import com.dsdelivery.restaurant.ui.screens.orders.detail.ReceiptImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import coil.request.ImageRequest
import com.dsdelivery.restaurant.ui.components.LoadingView
import com.dsdelivery.restaurant.ui.components.BackBar
import com.dsdelivery.restaurant.ui.components.DsPill
import com.dsdelivery.restaurant.data.model.weightText
import com.dsdelivery.restaurant.ui.theme.ErrorText
import androidx.compose.material.icons.filled.Delete
import com.dsdelivery.restaurant.ui.preview.SampleData
import com.dsdelivery.restaurant.ui.theme.WarningText
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.DSRestaurantTheme
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import java.text.NumberFormat
import java.util.Locale

@Composable
fun ProductFormScreen(
    viewModel: ProductFormViewModel,
    onNavigateBack: () -> Unit,
    /** "Menyudan olib tashlash" of an existing dish; the menu asks for confirmation. */
    onDelete: () -> Unit = {},
    modifier: Modifier = Modifier
) {
    val state by viewModel.uiState.collectAsState()
    val manager = LocalManagerCode.current

    ProductFormContent(
        state = state,
        onNavigateBack = onNavigateBack,
        onNameChange = viewModel::onNameChange,
        onPriceChange = viewModel::onPriceChange,
        onDescriptionChange = viewModel::onDescriptionChange,
        onCategoryChange = viewModel::onCategoryChange,
        onAvailabilityChange = viewModel::onAvailabilityChange,
        onSaveProduct = {
            val save = { viewModel.saveProduct(onSuccess = onNavigateBack) }
            if (state.isEditMode && state.priceChanged) manager.run(ManagerArea.PRICE, save) else save()
        },
        onImagePicked = viewModel::onImagePicked,
        onImageRemoved = viewModel::onImageRemoved,
        onImageProblem = viewModel::onImageProblem,
        onReload = viewModel::loadInitialData,
        onDismissError = viewModel::dismissError,
        onOpenHours = { viewModel.showHours(true) },
        onWeightChange = viewModel::onWeightChange,
        onMinGramsChange = viewModel::onMinGramsChange,
        onDelete = onDelete,
        modifier = modifier
    )
    if (state.showHoursSheet) SaleHoursSheet(
        subtitle = state.name, subject = state.name, initial = state.saleHours, busy = false,
        onSave = viewModel::onHoursPicked, onDismiss = { viewModel.showHours(false) }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProductFormContent(
    state: ProductFormUiState,
    onNavigateBack: () -> Unit,
    onDelete: () -> Unit = {},
    onNameChange: (String) -> Unit,
    onPriceChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onCategoryChange: (String?) -> Unit,
    onAvailabilityChange: (Boolean) -> Unit,
    onSaveProduct: () -> Unit,
    onReload: () -> Unit,
    onDismissError: () -> Unit,
    modifier: Modifier = Modifier,
    onImagePicked: (ByteArray) -> Unit = {},
    onImageRemoved: () -> Unit = {},
    onImageProblem: (String) -> Unit = {},
    onOpenHours: () -> Unit = {},
    onWeightChange: (Boolean) -> Unit = {},
    onMinGramsChange: (Int) -> Unit = {}
) {
    val scrollState = rememberScrollState()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    // A dish photo is shown small in the customer menu: 1024 px and about 600 KB are plenty (the server accepts up to 4 MB).
    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { ReceiptImage.compressToJpeg(context, uri, maxSide = 1024, targetBytes = 600 * 1024) }
                if (bytes == null) onImageProblem("Bu fayl rasm emas yoki ochilmadi. Boshqa rasm tanlang.") else onImagePicked(bytes)
            }
        }
    }

    Scaffold(
        topBar = {
            BackBar(if (state.isEditMode) "Taomni tahrirlash" else "Yangi taom", onNavigateBack) {
                if (state.isEditMode) IconButton(onClick = onDelete) { Icon(Icons.Default.Delete, contentDescription = "Menyudan olib tashlash", tint = ErrorText) }
            }
        },
        modifier = modifier
    ) { innerPadding ->
        if (state.isLoadingProduct) {
            LoadingView(
                message = "Yuklanmoqda...",
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            )
            return@Scaffold
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .background(MaterialTheme.colorScheme.background)
                .verticalScroll(scrollState)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // Error Banner (if any)
            if (state.errorMessage != null && !state.isVersionConflict) {
                Surface(
                    color = ErrorRed.copy(alpha = 0.1f),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.Warning,
                            contentDescription = null,
                            tint = ErrorRed,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = state.errorMessage,
                            style = MaterialTheme.typography.bodySmall,
                            color = ErrorRed,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(
                            onClick = onDismissError,
                            modifier = Modifier.size(24.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "Yopish",
                                tint = ErrorRed,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }

            // Product Name Field
            OutlinedTextField(
                value = state.name,
                onValueChange = onNameChange,
                label = { Text("Taom nomi") },
                singleLine = true,
                isError = state.nameError != null,
                supportingText = {
                    if (state.nameError != null) {
                        Text(state.nameError, color = MaterialTheme.colorScheme.error)
                    }
                },
                modifier = Modifier.fillMaxWidth()
            )

            // Price Field
            val formattedPricePreview = state.priceInput.toIntOrNull()?.let {
                val fmt = NumberFormat.getNumberInstance(Locale("uz", "UZ"))
                "${fmt.format(it)} so‘m"
            }

            OutlinedTextField(
                value = state.priceInput,
                onValueChange = onPriceChange,
                label = { Text(if (state.soldByWeight == true) "1 kg narxi" else "Narxi") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                trailingIcon = { Text("so‘m", modifier = Modifier.padding(end = 12.dp), color = MaterialTheme.colorScheme.onSurfaceVariant) },
                isError = state.priceError != null,
                supportingText = {
                    Column {
                        if (state.priceError != null) {
                            Text(state.priceError, color = MaterialTheme.colorScheme.error)
                        } else if (formattedPricePreview != null) {
                            Text(formattedPricePreview, color = BrandPrimary, fontWeight = FontWeight.Medium)
                        }
                        // Server rule (Stage 6F): an existing product's price can only be changed while the restaurant is paused.
                        if (state.isEditMode) {
                            Text("Narxni o‘zgartirish uchun avval Sozlamalarda qabulni to‘xtating.")
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth()
            )

            // Sold by weight: the price above is for 1 kg, the customer picks grams or a sum
            if (state.soldByWeight != null) {
                Card(
                    modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
                ) {
                    Row(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("Kilolab sotiladi", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                        Switch(
                            checked = state.soldByWeight, onCheckedChange = onWeightChange,
                            colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = BrandPrimary)
                        )
                    }
                    if (state.soldByWeight) {
                        HorizontalDivider()
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Eng kami", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                            Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                // A value set elsewhere stays visible and chosen
                                (listOf(50, 100, 300, 500) + state.minGrams).distinct().sorted().forEach { g -> DsPill(weightText(g), state.minGrams == g) { onMinGramsChange(g) } }
                            }
                        }
                    }
                }
            }

            // Category Selection Row
            if (state.categories.isNotEmpty()) {
                Column {
                    Text(
                        text = "Toifa",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(modifier = Modifier.height(6.dp))

                    val catScrollState = rememberScrollState()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(catScrollState),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        state.categories.forEach { cat ->
                            DsPill(cat.name, state.categoryId == cat.id) { onCategoryChange(cat.id) }
                        }
                    }
                }
            }

            // Availability Toggle Card
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surface
                ),
                elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Sotuvda",
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        if (!state.isAvailable) {
                            Text(
                                text = "Vaqtincha to‘xtatilgan",
                                style = MaterialTheme.typography.bodyMedium,
                                color = WarningText
                            )
                        }
                    }

                    Switch(
                        checked = state.isAvailable,
                        onCheckedChange = onAvailabilityChange,
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = BrandPrimary,
                            uncheckedThumbColor = Color.White,
                            uncheckedTrackColor = WarningOrange.copy(alpha = 0.5f)
                        )
                    )
                }
                if (state.hoursAllowed) {
                    HorizontalDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable(onClick = onOpenHours).padding(14.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.Schedule, contentDescription = null, tint = BrandPrimary)
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Sotuv soati", style = MaterialTheme.typography.bodyLarge)
                            Text(SaleHoursText.sentence(state.saleHours), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
                    }
                }
            }

            // Description Field
            OutlinedTextField(
                value = state.description,
                onValueChange = onDescriptionChange,
                label = { Text("Tavsif") },
                minLines = 3,
                maxLines = 5,
                modifier = Modifier.fillMaxWidth()
            )

            // Photo: pick from the gallery/camera roll; the app shrinks it before sending (an editing dish uploads at once, a new one after saving).
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Taom rasmi",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(modifier = Modifier.height(8.dp))

                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(180.dp),
                    shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
                ) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        val shown: Any? = state.pendingImage ?: state.imageUrl
                        if (shown != null) {
                            AsyncImage(
                                model = ImageRequest.Builder(LocalContext.current).data(shown).crossfade(true).build(),
                                contentDescription = "Taom rasmi",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clip(RoundedCornerShape(12.dp))
                            )
                        } else {
                            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                                Icon(
                                    imageVector = Icons.Default.Image,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f),
                                    modifier = Modifier.size(48.dp)
                                )
                                Spacer(modifier = Modifier.height(8.dp))
                                Text(
                                    text = "Rasm yo‘q (ixtiyoriy)",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        if (state.imageBusy) {
                            CircularProgressIndicator(color = BrandPrimary)
                        }
                    }
                }

                Spacer(modifier = Modifier.height(8.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(
                        onClick = { photoPicker.launch("image/*") },
                        enabled = !state.imageBusy && !state.isSubmitting,
                        modifier = Modifier.weight(1f).height(44.dp),
                        shape = RoundedCornerShape(24.dp)
                    ) {
                        Icon(imageVector = Icons.Default.AddPhotoAlternate, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(if (state.pendingImage != null || !state.imageUrl.isNullOrBlank()) "Rasmni almashtirish" else "Rasm tanlash", fontSize = 13.sp)
                    }
                    if (state.pendingImage != null || !state.imageUrl.isNullOrBlank()) {
                        OutlinedButton(
                            onClick = onImageRemoved,
                            enabled = !state.imageBusy && !state.isSubmitting,
                            modifier = Modifier.height(44.dp),
                            shape = RoundedCornerShape(24.dp)
                        ) {
                            Text("O‘chirish", fontSize = 13.sp)
                        }
                    }
                }
                state.imageNotice?.let {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Action Buttons
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                // Cancel Button
                OutlinedButton(
                    onClick = onNavigateBack,
                    enabled = !state.isSubmitting,
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp),
                    shape = RoundedCornerShape(24.dp)
                ) {
                    Text("Bekor qilish", fontSize = 13.sp)
                }

                // Primary Save / Update Button
                Button(
                    onClick = onSaveProduct,
                    enabled = state.isFormValid && !state.isSubmitting,
                    modifier = Modifier
                        .weight(1.4f)
                        .height(48.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary),
                    shape = RoundedCornerShape(24.dp)
                ) {
                    if (state.isSubmitting) {
                        CircularProgressIndicator(
                            color = Color.White,
                            modifier = Modifier.size(20.dp),
                            strokeWidth = 2.dp
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Saqlanmoqda...", fontSize = 13.sp)
                    } else {
                        Icon(imageVector = Icons.Default.Check, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = if (state.isEditMode) "Saqlash" else "Qo‘shish",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(16.dp))
        }

        // Version Conflict Dialog (HTTP 409 VERSION_CONFLICT)
        if (state.isVersionConflict) {
            AlertDialog(
                onDismissRequest = onDismissError,
                icon = {
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = null,
                        tint = WarningOrange,
                        modifier = Modifier.size(36.dp)
                    )
                },
                title = {
                    Text(
                        text = "Boshqa joyda o‘zgartirilgan",
                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                    )
                },
                text = {
                    Text(
                        text = "Bu taom boshqa qurilmada o‘zgartirilgan. Yangilab, qayta urinib ko‘ring.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                },
                confirmButton = {
                    Button(
                        onClick = onReload,
                        colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)
                    ) {
                        Icon(imageVector = Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Yangilash")
                    }
                },
                dismissButton = {
                    TextButton(onClick = onDismissError) {
                        Text("Yopish")
                    }
                },
                shape = RoundedCornerShape(16.dp)
            )
        }
    }
}

@Preview(showBackground = true)
@Composable
private fun ProductFormScreenPreview() {
    DSRestaurantTheme {
        ProductFormContent(
            state = ProductFormUiState(
                slug = "demo-restoran",
                name = "Klassik Burger",
                priceInput = "25000",
                description = "Suvli mol go‘shti, yangi sous",
                isAvailable = true,
                categories = SampleData.sampleCategories
            ),
            onNavigateBack = {},
            onNameChange = {},
            onPriceChange = {},
            onDescriptionChange = {},
            onCategoryChange = {},
            onAvailabilityChange = {},
            onSaveProduct = {},
            onReload = {},
            onDismissError = {}
        )
    }
}
