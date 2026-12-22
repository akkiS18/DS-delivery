package com.dsdelivery.restaurant.ui.screens.products

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.NightsStay
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.dsdelivery.restaurant.data.model.Category
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.SaleDraft
import com.dsdelivery.restaurant.data.model.SaleHours
import com.dsdelivery.restaurant.data.model.SaleHoursText
import com.dsdelivery.restaurant.data.model.SaleMode
import com.dsdelivery.restaurant.data.model.canHaveHours
import com.dsdelivery.restaurant.ui.components.CategoryChipRow
import com.dsdelivery.restaurant.ui.theme.BrandDark
import com.dsdelivery.restaurant.ui.theme.BrandMintLight
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.BrandPrimaryDark
import com.dsdelivery.restaurant.ui.theme.ErrorRed
import com.dsdelivery.restaurant.ui.theme.TextMuted
import com.dsdelivery.restaurant.ui.theme.WarningBg
import com.dsdelivery.restaurant.ui.theme.WarningOrange
import com.dsdelivery.restaurant.ui.theme.WarningText

/** The switch was turned off: until tomorrow, or until somebody switches it on (mockup 11.3). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SwitchOffSheet(product: Product, onToday: () -> Unit, onUntilOn: () -> Unit, onDismiss: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Color.White, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 16.dp).navigationBarsPadding(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("${product.name} sotuvdan olinsinmi?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text("Mijoz uni kulrang ko‘radi, buyurtma bera olmaydi.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            BigChoice(Icons.Default.NightsStay, "Bugun tugadi", "Keyingi ish kuni o‘zi yoqiladi", WarningBg, WarningOrange, WarningText, onToday)
            BigChoice(Icons.Default.Block, "Men yoqmaguncha", "O‘zi yoqilmaydi, qo‘lda yoqasiz", Color.White, TextMuted, MaterialTheme.colorScheme.onSurface, onUntilOn)
            TextButton(onClick = onDismiss, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("Sotuvda qolsin", fontWeight = FontWeight.Bold) }
        }
    }
}

@Composable
private fun BigChoice(icon: ImageVector, title: String, detail: String, bg: Color, border: Color, fg: Color, onClick: () -> Unit) {
    Surface(onClick = onClick, color = bg, shape = RoundedCornerShape(14.dp), border = BorderStroke(1.dp, border), modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(24.dp))
            Column {
                Text(title, color = fg, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                Text(detail, color = fg, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

/** Marking the dishes that are sold at the same hours (mockup 11.8). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SelectDishesScreen(
    products: List<Product>, categories: List<Category>, selected: Set<String>, busy: Boolean,
    onSelect: (Set<String>) -> Unit, onClose: () -> Unit, onSave: (SaleHours?) -> Unit, modifier: Modifier = Modifier
) {
    var category by remember { mutableStateOf<String?>(null) }
    var sheet by remember { mutableStateOf(false) }
    BackHandler(onBack = onClose)
    val shown = products.filter { it.canHaveHours && (category == null || it.categoryId == category) }
    val shownIds = shown.map { it.id }.toSet()
    val groupName = categories.firstOrNull { it.id == category }?.name ?: "Barchasi"
    if (sheet) {
        val chosen = products.filter { it.id in selected }
        SaleHoursSheet(
            subtitle = if (chosen.size == 1) chosen[0].name else "${chosen.size} ta taom", subject = if (chosen.size == 1) chosen[0].name else "${chosen.size} ta taom",
            // All of them already share one schedule: start from it.
            initial = chosen.map { it.saleHours }.distinct().singleOrNull(), busy = busy, onSave = onSave, onDismiss = { sheet = false }
        )
    }
    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text(if (selected.isEmpty()) "Taomlarni belgilang" else "${selected.size} ta taom tanlandi", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.Default.Close, contentDescription = "Yopish") } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = BrandDark, titleContentColor = Color.White, navigationIconContentColor = Color.White)
            )
        },
        bottomBar = {
            Surface(shadowElevation = 4.dp) {
                Button(
                    onClick = { sheet = true }, enabled = selected.isNotEmpty() && !busy, shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.fillMaxWidth().padding(16.dp).heightIn(min = 52.dp)
                ) { Icon(Icons.Default.Schedule, contentDescription = null, modifier = Modifier.padding(end = 8.dp)); Text("Soat qo‘yish", fontWeight = FontWeight.Bold) }
            }
        }
    ) { inner ->
        Column(Modifier.fillMaxSize().padding(inner)) {
            Text("Bir xil soatda sotiladigan taomlarni belgilang.", modifier = Modifier.padding(16.dp, 12.dp), style = MaterialTheme.typography.bodyMedium)
            if (categories.isNotEmpty()) CategoryChipRow(categories = categories, selectedCategoryId = category, onCategorySelected = { category = it })
            LazyColumn(contentPadding = PaddingValues(16.dp, 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    val all = shownIds.isNotEmpty() && selected.containsAll(shownIds)
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(all, role = Role.Checkbox) { onSelect(if (it) selected + shownIds else selected - shownIds) }, verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = all, onCheckedChange = null, modifier = Modifier.padding(horizontal = 12.dp))
                        Text("$groupName: hammasi (${shown.size})", fontWeight = FontWeight.Bold)
                    }
                }
                items(shown, key = { it.id }) { p ->
                    val on = p.id in selected
                    Surface(
                        shape = RoundedCornerShape(12.dp), color = if (on) BrandMintLight else Color.White, border = BorderStroke(if (on) 2.dp else 1.dp, if (on) BrandPrimary else TextMuted),
                        modifier = Modifier.fillMaxWidth().toggleable(on, role = Role.Checkbox) { onSelect(if (it) selected + p.id else selected - p.id) }
                    ) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Checkbox(checked = on, onCheckedChange = null)
                            Column {
                                Text(p.name, fontWeight = FontWeight.Bold)
                                Text(SaleHoursText.sentence(p.saleHours), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}

private val MODES = listOf(
    SaleMode.ALWAYS to ("Doim" to "Restoran ochiq paytda"), SaleMode.FROM to ("Soatdan boshlab" to "Masalan, 11:00 dan"),
    SaleMode.UNTIL to ("Soatgacha" to "Masalan, 11:00 gacha"), SaleMode.RANGES to ("Oraliqda" to "Masalan, 09:00–11:00")
)

/** "Sotuv soati" (mockup 11.9 - 11.11). [onSave] null = always on sale. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SaleHoursSheet(subtitle: String, subject: String, initial: SaleHours?, busy: Boolean, onSave: (SaleHours?) -> Unit, onDismiss: () -> Unit) {
    var draft by remember { mutableStateOf(SaleDraft.of(initial)) }
    var daysOpen by remember { mutableStateOf(draft.days.size < 7) }
    // Which time is being picked: its title, its value, and where the answer goes.
    var picking by remember { mutableStateOf<Triple<String, String, (String) -> SaleDraft>?>(null) }
    picking?.let { (title, value, put) -> TimeDialog(title, value, onPick = { draft = put(it); picking = null }, onDismiss = { picking = null }) }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Color.White, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 20.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Column {
                Text("Sotuv soati", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            MODES.chunked(2).forEach { pair ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    pair.forEach { (mode, text) ->
                        val on = draft.mode == mode
                        Surface(
                            shape = RoundedCornerShape(12.dp), color = if (on) BrandMintLight else Color.White, border = BorderStroke(if (on) 2.dp else 1.dp, if (on) BrandPrimary else TextMuted),
                            modifier = Modifier.weight(1f).selectable(on, role = Role.RadioButton) { draft = draft.copy(mode = mode) }
                        ) {
                            Column(Modifier.padding(12.dp)) {
                                Text(text.first, fontWeight = FontWeight.Bold)
                                Text(text.second, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
            when (draft.mode) {
                SaleMode.ALWAYS -> {}
                SaleMode.FROM -> Labeled("Nechadan") { TimeField(draft.from, Modifier.fillMaxWidth()) { picking = Triple("Nechadan?", draft.from) { draft.copy(from = it) } } }
                SaleMode.UNTIL -> Labeled("Nechagacha") { TimeField(draft.until, Modifier.fillMaxWidth()) { picking = Triple("Nechagacha?", draft.until) { draft.copy(until = it) } } }
                SaleMode.RANGES -> Labeled("Qaysi soatlarda") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        draft.ranges.forEachIndexed { i, (a, b) ->
                            fun put(r: Pair<String, String>) = draft.copy(ranges = draft.ranges.toMutableList().also { it[i] = r })
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TimeField(a, Modifier.weight(1f)) { picking = Triple("Nechadan?", a) { put(it to b) } }
                                Text("–")
                                TimeField(b, Modifier.weight(1f)) { picking = Triple("Nechagacha?", b) { put(a to it) } }
                                if (draft.ranges.size > 1) IconButton(onClick = { draft = draft.copy(ranges = draft.ranges.filterIndexed { n, _ -> n != i }) }) {
                                    Icon(Icons.Default.Close, contentDescription = "Oraliqni olib tashlash", tint = ErrorRed)
                                }
                            }
                        }
                        if (draft.ranges.size < SaleDraft.MAX_RANGES) TextButton(onClick = { draft = draft.copy(ranges = draft.ranges + ("17:00" to "20:00")) }) {
                            Icon(Icons.Default.Add, contentDescription = null); Text("Yana oraliq qo‘shish", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            if (draft.mode != SaleMode.ALWAYS) {
                if (!daysOpen) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("Har kuni", modifier = Modifier.weight(1f))
                        TextButton(onClick = { daysOpen = true }) { Text("Kunlarni tanlash", fontWeight = FontWeight.Bold) }
                    }
                } else Labeled("Qaysi kunlari") {
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        SaleHoursText.DAY_SHORT.forEachIndexed { i, name ->
                            Cell(name, (i + 1) in draft.days, Modifier.weight(1f)) { draft = draft.copy(days = if ((i + 1) in draft.days) draft.days - (i + 1) else draft.days + (i + 1)) }
                        }
                    }
                }
            }
            val problem = draft.problem
            Surface(color = if (problem == null) BrandMintLight else WarningBg, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp)) {
                    Text(problem ?: draft.summary(subject), fontWeight = FontWeight.Bold, color = if (problem == null) BrandPrimaryDark else WarningText)
                    if (problem == null) draft.customerNote?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = BrandPrimaryDark) }
                }
            }
            Button(
                onClick = { onSave(draft.toHours()) }, enabled = problem == null && !busy, shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary), modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)
            ) { Text("Saqlash", fontWeight = FontWeight.Bold) }
        }
    }
}

@Composable
private fun Labeled(label: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { Text(label, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold); content() }
}

@Composable
private fun TimeField(value: String, modifier: Modifier, onClick: () -> Unit) {
    Surface(onClick = onClick, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, TextMuted), color = Color.White, modifier = modifier) {
        Row(Modifier.padding(14.dp, 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            Icon(Icons.Default.ExpandMore, contentDescription = null)
        }
    }
}

@Composable
private fun Cell(text: String, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Surface(shape = RoundedCornerShape(10.dp), color = if (on) BrandPrimary else BrandMintLight, modifier = modifier.clickable(role = Role.Button, onClick = onClick)) {
        Text(text, textAlign = TextAlign.Center, fontWeight = FontWeight.SemiBold, color = if (on) Color.White else BrandDark, modifier = Modifier.padding(vertical = 13.dp))
    }
}

/** Two taps instead of a clock face: the hour, then the minutes in tens. */
@Composable
private fun TimeDialog(title: String, value: String, onPick: (String) -> Unit, onDismiss: () -> Unit) {
    var hour by remember { mutableStateOf(value.take(2)) }
    var minute by remember { mutableStateOf(value.takeLast(2)) }
    Dialog(onDismissRequest = onDismiss) {
        Surface(shape = RoundedCornerShape(20.dp), color = Color.White) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(title, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Text("$hour:$minute", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.headlineMedium, color = BrandPrimaryDark)
                }
                Text("Soat", style = MaterialTheme.typography.titleSmall)
                ((6..23) + (0..5)).map { "%02d".format(it) }.chunked(6).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { row.forEach { Cell(it, it == hour, Modifier.weight(1f)) { hour = it } } }
                }
                Text("Daqiqa", style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { listOf("00", "10", "20", "30", "40", "50").forEach { Cell(it, it == minute, Modifier.weight(1f)) { minute = it } } }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onDismiss) { Text("Bekor qilish") }
                    Button(onClick = { onPick("$hour:$minute") }, colors = ButtonDefaults.buttonColors(containerColor = BrandPrimary)) { Text("Tayyor", fontWeight = FontWeight.Bold) }
                }
            }
        }
    }
}
