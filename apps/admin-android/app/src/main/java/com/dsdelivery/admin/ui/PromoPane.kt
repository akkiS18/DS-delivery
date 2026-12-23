package com.dsdelivery.admin.ui

import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.ConfirmDialog
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton as KitPrimaryButton
import com.dsdelivery.admin.ui.kit.SecondaryButton
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.PromoDto
import com.dsdelivery.admin.data.PromoOverviewDto
import com.dsdelivery.admin.data.RestaurantRefDto
import com.dsdelivery.admin.data.SlideDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * "Aksiya": the 1+1 offers (which dishes, on/off, cap per order) and the slides on the customers' home screen (news and offers: picture, order,
 * on/off). Replaces the /aksiya bot command. Anything that changes what customers pay asks first; the server audits every change.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PromoPane(onMessage: (String) -> Unit) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf(app.cache.promo) }
    val gate = remember { LoadGate() }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }

    var confirmToggle by remember { mutableStateOf<Pair<PromoDto, Boolean>?>(null) }
    var dishesFor by remember { mutableStateOf<PromoDto?>(null) }
    var capFor by remember { mutableStateOf<PromoDto?>(null) }
    var deletePromo by remember { mutableStateOf<PromoDto?>(null) }
    var newPromo by remember { mutableStateOf(false) }
    var newSlide by remember { mutableStateOf(false) }
    var deleteSlide by remember { mutableStateOf<SlideDto?>(null) }
    var lookFor by remember { mutableStateOf<SlideDto?>(null) }
    var cutoutFor by rememberSaveable { mutableStateOf<String?>(null) }
    var photoFor by rememberSaveable { mutableStateOf<String?>(null) }

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.promo()) {
                is ApiResult.Ok -> { data = r.data; app.cache.promo = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    LifecyclePollEffect(intervalMs = 30_000) { load() }

    /** One server change: tells the administrator the result (or why not) and reloads the list. */
    fun run(done: String?, block: suspend () -> ApiResult<*>) {
        if (saving) return
        saving = true
        scope.launch {
            val r = block()
            if (r is ApiResult.Ok<*>) {
                if (done != null) onMessage(done)
            } else {
                unwrap(r, onMessage)
            }
            saving = false
            load(force = true)
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        val id = photoFor
        photoFor = null
        if (uri == null || id == null || saving) return@rememberLauncherForActivityResult
        saving = true
        scope.launch {
            val jpeg = withContext(Dispatchers.IO) { ImagePrep.prepare(context, uri) }
            if (jpeg == null) {
                onMessage("Rasmni öqib bölmadi. Boşqa rasm tanlang.")
            } else if (unwrap(app.repository.setSlideImage(id, jpeg), onMessage) != null) {
                onMessage("Slayd rasmi saqlandi.")
            }
            saving = false
            load(force = true)
        }
    }

    val cutoutPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        val id = cutoutFor
        cutoutFor = null
        if (uri == null || id == null || saving) return@rememberLauncherForActivityResult
        saving = true
        scope.launch {
            when (val r = withContext(Dispatchers.IO) { ImagePrep.prepareCutout(context, uri) }) {
                is ImagePrep.Cutout.Ready -> if (unwrap(app.repository.setSlideCutout(id, r.webp), onMessage) != null) onMessage("Fonsiz rasm saqlandi.")
                ImagePrep.Cutout.Solid -> onMessage("Rasm foni olib taşlanmagan. Foni şaffof PNG yoki WebP tanlang.")
                ImagePrep.Cutout.Unreadable -> onMessage("Rasmni öqib bölmadi. Boşqa rasm tanlang.")
            }
            saving = false
            load(force = true)
        }
    }

    fun move(list: List<SlideDto>, i: Int, delta: Int) {
        val j = i + delta
        if (j !in list.indices) return
        val order = list.toMutableList()
        val t = order[i]
        order[i] = order[j]
        order[j] = t
        run(null) {
            var last: ApiResult<*> = ApiResult.Ok(Unit)
            order.forEachIndexed { idx, s ->
                if (s.position != idx && last is ApiResult.Ok<*>) last = app.repository.setSlidePosition(s.id, idx)
            }
            last
        }
    }

    PullRefresh(
        onRefresh = {
            if (!refreshing) {
                refreshing = true
                scope.launch { try { load(force = true) } finally { refreshing = false } }
            }
        },
        refreshing = refreshing,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — röyxat eskirgan bölişi mumkin", Tone.URGENT) }
            val d = data
            if (d == null) {
                item(contentType = "placeholder") { ListPlaceholder(offline) { scope.launch { load(force = true) } } }
            } else {
                item(contentType = "header") { Text("Aksiyalar (1+1)", style = MaterialTheme.typography.titleLarge) }
                item(contentType = "info") {
                    Text(
                        "Har ikki donadan arzonroği bepul, puli restoran hisobidan. Aksiyali buyurtmada platforma xizmati olinmaydi (çizilib körsatiladi).",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (d.promotions.isEmpty()) item(contentType = "empty") { EmptyState(title = "Aksiya yöq") }
                items(d.promotions, key = { it.id }, contentType = { "promo" }) { p ->
                    val productIdSet = remember(p.productIds) { p.productIds.toSet() }
                    val chosen = remember(p.dishes, productIdSet) { p.dishes.filter { it.id in productIdSet } }
                    AdminCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(p.title, style = MaterialTheme.typography.titleMedium)
                                Text(p.restaurantName, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Switch(checked = p.isActive, enabled = !saving, onCheckedChange = { confirmToggle = p to it })
                        }
                        Text(
                            if (p.isActive) "Yoqilgan" else "Öçiq", fontWeight = FontWeight.SemiBold,
                            color = if (p.isActive) OkColor else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            if (chosen.isEmpty()) "Taom tanlanmagan" else "Taomlar: " + chosen.joinToString(", ") { it.name },
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        Text(
                            p.maxFreePerOrder?.let { "Bitta buyurtmada eng köpi bilan $it ta bepul" } ?: "Bitta buyurtmadagi bepul donalar çeklanmagan",
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SecondaryButton("Taomlarni tanlaş", { dishesFor = p }, Modifier, enabled = !saving)
                            SecondaryButton("Limit", { capFor = p }, Modifier, enabled = !saving)
                            OutlinedButton(enabled = !saving, onClick = { deletePromo = p }) { Text("Öçiriş", color = UrgentColor) }
                        }
                    }
                }
                item(contentType = "actions") { KitPrimaryButton("Yangi aksiya", { newPromo = true }, enabled = !saving) }

                item(contentType = "header") { Text("Slaydlar (boş sahifa)", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 12.dp)) }
                item(contentType = "info") {
                    Text(
                        "Yangilik va çegirmalar boş sahifada aylanib turadi. Rasm 2:1 (masalan 1024×512) bölsin: ilovaning eski versiyasi şuni körsatadi. Yangisi yozuv, rang va fonsiz rasmni alohida oladi.",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (d.banners.isEmpty()) item(contentType = "empty") { EmptyState(title = "Slayd yöq") }
                itemsIndexed(d.banners, key = { _, s -> s.id }, contentType = { _, _ -> "banner" }) { i, s ->
                    AdminCard {
                        SlidePreview(s)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(s.title, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    s.promotionTitle?.let { "Aksiya: $it" } ?: s.restaurantName?.let { "Restoran: $it" } ?: "Heç qayerga ötmaydi",
                                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            Switch(checked = s.isActive, enabled = !saving && s.hasImage, onCheckedChange = { on -> run(null) { app.repository.setSlideActive(s.id, on) } })
                        }
                        Text(
                            when {
                                !s.hasImage -> "Rasm yöq"
                                s.live -> "Mijozlarga körinmoqda"
                                s.isActive -> "Yoqilgan, lekin hozir körinmaydi (aksiyasi öçiq yoki taomi sotuvda emas)"
                                else -> "Öçiq"
                            },
                            fontWeight = FontWeight.SemiBold,
                            color = if (s.live) OkColor else MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium,
                        )
                        Text(
                            slideMissing(s)?.let { "Harakatli slayd uçun yetişmaydi: $it" } ?: ("Harakatli slayd tayyor" + (s.productName?.let { ": $it" } ?: "")),
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.Center) {
                            SecondaryButton("Yozuv va rang", { lookFor = s }, Modifier, enabled = !saving)
                            SecondaryButton("Fonsiz rasm", { cutoutFor = s.id; cutoutPicker.launch("image/*") }, Modifier, enabled = !saving)
                            SecondaryButton("Rasm", { photoFor = s.id; picker.launch("image/*") }, Modifier, enabled = !saving)
                            IconButton(onClick = { move(d.banners, i, -1) }, enabled = !saving && i > 0) {
                                Icon(Icons.Filled.ArrowUpward, contentDescription = "Yuqoriga")
                            }
                            IconButton(onClick = { move(d.banners, i, 1) }, enabled = !saving && i < d.banners.size - 1) {
                                Icon(Icons.Filled.ArrowDownward, contentDescription = "Pastga")
                            }
                            OutlinedButton(enabled = !saving, onClick = { deleteSlide = s }) { Text("Öçiriş", color = UrgentColor) }
                        }
                    }
                }
                item(contentType = "actions") { KitPrimaryButton("Yangi slayd", { newSlide = true }, enabled = !saving) }
            }
        }
    }

    confirmToggle?.let { (p, on) ->
        ConfirmDialog(
            title = if (on) "${p.title}: yoqilsinmi?" else "${p.title}: öçirilsinmi?",
            message = if (on) "Mijozlar ${p.restaurantName} menyusida «Çegirmalar» toifasini köradi va har ikki donadan arzonroği bepul böladi (puli restoran hisobidan)."
            else "«Çegirmalar» toifasi va aksiya slaydi yöqoladi, savatdagi bepul donalar narxga qaytadi.",
            confirmText = if (on) "Ha, yoqiş" else "Ha, öçiriş",
            onConfirm = {
                confirmToggle = null
                run(if (on) "${p.title} yoqildi." else "${p.title} öçirildi.") { app.repository.setPromotionActive(p.id, on) }
            },
            onDismiss = { confirmToggle = null },
            danger = !on,
            busy = saving,
            dismissText = "Yöq",
        )
    }

    dishesFor?.let { p ->
        DishesDialog(
            promo = p, busy = saving, onDismiss = { dishesFor = null },
            onSave = { ids ->
                dishesFor = null
                run("${p.title}: ${ids.size} ta taom tanlandi.") { app.repository.setPromotionDishes(p.id, ids) }
            },
        )
    }

    capFor?.let { p ->
        CapDialog(
            promo = p, busy = saving, onDismiss = { capFor = null },
            onSave = { cap ->
                capFor = null
                run(if (cap == 0) "Limit olib taşlandi." else "Limit: $cap ta.") { app.repository.setPromotionCap(p.id, cap) }
            },
        )
    }

    deletePromo?.let { p ->
        ConfirmDialog(
            title = "${p.title}: öçirilsinmi?",
            message = "Aksiya butunlay öçadi, uning slaydi ham öçiriladi. Berilgan buyurtmalarga ta’sir qilmaydi.",
            confirmText = "Ha, öçiriş",
            onConfirm = {
                deletePromo = null
                run("${p.title} öçirildi.") { app.repository.deletePromotion(p.id) }
            },
            onDismiss = { deletePromo = null },
            danger = true,
            busy = saving,
            dismissText = "Yöq",
        )
    }

    lookFor?.let { s ->
        SlideLookDialog(
            slide = s, busy = saving, onDismiss = { lookFor = null },
            onSave = { look ->
                lookFor = null
                run("Slayd yozuvi saqlandi.") { app.repository.setSlideLook(s.id, look) }
            },
        )
    }

    deleteSlide?.let { s ->
        ConfirmDialog(
            title = "«${s.title}» slaydi öçirilsinmi?",
            message = "Slayd va uning rasmi öçadi.",
            confirmText = "Ha, öçiriş",
            onConfirm = {
                deleteSlide = null
                run("Slayd öçirildi.") { app.repository.deleteSlide(s.id) }
            },
            onDismiss = { deleteSlide = null },
            danger = true,
            busy = saving,
            dismissText = "Yöq",
        )
    }

    if (newPromo) {
        NewPromoDialog(
            restaurants = data?.restaurants.orEmpty(), busy = saving, onDismiss = { newPromo = false },
            onCreate = { restaurantId, title ->
                newPromo = false
                run("Aksiya qöşildi (öçiq). Taomlarini tanlang.") { app.repository.createPromotion(restaurantId, title) }
            },
        )
    }

    if (newSlide) {
        NewSlideDialog(
            restaurants = data?.restaurants.orEmpty(), promos = data?.promotions.orEmpty(), busy = saving, onDismiss = { newSlide = false },
            onCreate = { title, restaurantId, promotionId ->
                newSlide = false
                saving = true
                scope.launch {
                    val res = unwrap(app.repository.createSlide(title, restaurantId, promotionId), onMessage)
                    saving = false
                    load(force = true)
                    if (res != null) {
                        onMessage("Slayd qöşildi (öçiq). Endi rasm tanlang.")
                        photoFor = res.id
                        picker.launch("image/*")
                    }
                }
            },
        )
    }
}

/** The slide's own picture (read from the server and cached in memory by slide id & imageVersion). */
@Composable
private fun SlidePreview(slide: SlideDto) {
    val app = AdminApp.instance
    val cacheKey = "${slide.id}:${slide.imageVersion ?: 0}"
    var attempt by remember(cacheKey) { mutableIntStateOf(0) }
    var failed by remember(cacheKey) { mutableStateOf(false) }
    var bitmap by remember(cacheKey) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(cacheKey, slide.hasImage, attempt) {
        if (!slide.hasImage) {
            bitmap = null
            failed = false
        } else {
            failed = false
            val decoded = withContext(Dispatchers.IO) {
                val bytes = app.cache.slideImage(cacheKey) ?: app.repository.slideImage(slide.id)?.also {
                    app.cache.putSlideImage(cacheKey, it)
                }
                if (bytes == null) null
                else BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = 2 })?.asImageBitmap()
            }
            bitmap = decoded
            failed = decoded == null
        }
    }
    val b = bitmap
    val shape = RoundedCornerShape(12.dp)
    if (b != null) {
        Image(bitmap = b, contentDescription = slide.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxWidth().aspectRatio(2f).clip(shape))
    } else {
        val boxMod = Modifier.fillMaxWidth().aspectRatio(2f).clip(shape).background(MaterialTheme.colorScheme.surfaceVariant)
            .let { if (failed) it.clickable { attempt++ } else it }
        Box(boxMod, contentAlignment = Alignment.Center) {
            Text(
                when {
                    !slide.hasImage -> "Rasm yöq"
                    failed -> "Rasm yuklanmadi — qayta uriniş"
                    else -> "Rasm yuklanmoqda…"
                },
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun DishesDialog(promo: PromoDto, busy: Boolean, onDismiss: () -> Unit, onSave: (List<String>) -> Unit) {
    var chosen by remember { mutableStateOf(promo.productIds.toSet()) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("${promo.title}: taomlar") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                Text(
                    "1+1 faqat şu taomlarga amal qiladi. Ikki xil taom birga olinsa, arzonroği bepul böladi.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                var lastCategory: String? = "\u0000"
                promo.dishes.forEach { dish ->
                    if (dish.category != lastCategory) {
                        lastCategory = dish.category
                        Text(dish.category ?: "Toifasiz", fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp))
                    }
                    val on = dish.id in chosen
                    val toggle = { chosen = if (on) chosen - dish.id else chosen + dish.id }
                    Row(Modifier.fillMaxWidth().clickable { toggle() }, verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = on, onCheckedChange = { toggle() })
                        Column {
                            Text(dish.name)
                            Text(somText(dish.priceSom.toLong()), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(enabled = !busy && chosen.isNotEmpty(), onClick = { onSave(promo.dishes.map { it.id }.filter { it in chosen }) }) { Text("Saqlaş") } },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

@Composable
private fun CapDialog(promo: PromoDto, busy: Boolean, onDismiss: () -> Unit, onSave: (Int) -> Unit) {
    var text by remember { mutableStateOf(promo.maxFreePerOrder?.toString() ?: "") }
    val value = if (text.isBlank()) 0 else text.toIntOrNull()
    val ok = value != null && value in 0..100
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("${promo.title}: limit") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Bitta buyurtmada eng köpi bilan neçta bepul dona berilsin? Böş yoki 0 = çeklovsiz.", style = MaterialTheme.typography.bodyMedium)
                OutlinedTextField(
                    value = text, onValueChange = { if (it.length <= 3 && it.all(Char::isDigit)) text = it }, label = { Text("Bepul donalar soni") },
                    singleLine = true, isError = !ok, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = { TextButton(enabled = !busy && ok, onClick = { onSave(value ?: 0) }) { Text("Saqlaş") } },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

@Composable
private fun NewPromoDialog(restaurants: List<RestaurantRefDto>, busy: Boolean, onDismiss: () -> Unit, onCreate: (restaurantId: String, title: String) -> Unit) {
    var title by remember { mutableStateOf("") }
    var restaurantId by remember { mutableStateOf<String?>(null) }
    val ready = title.trim().length >= 2 && restaurantId != null
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Yangi aksiya (1+1)") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = title, onValueChange = { if (it.length <= 60) title = it }, label = { Text("Nomi (masalan: Lavaş)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text("Qaysi restoranda?", fontWeight = FontWeight.SemiBold)
                restaurants.forEach { r ->
                    Row(Modifier.fillMaxWidth().clickable { restaurantId = r.id }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = restaurantId == r.id, onClick = { restaurantId = r.id })
                        Text(r.name)
                    }
                }
                Text("Aksiya öçiq holda qöşiladi: avval taomlarini tanlang, keyin yoqing.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && ready, onClick = {
                restaurantId?.let { onCreate(it, title) }
            }) { Text("Qöşiş") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}

@Composable
private fun NewSlideDialog(
    restaurants: List<RestaurantRefDto>, promos: List<PromoDto>, busy: Boolean, onDismiss: () -> Unit,
    onCreate: (title: String, restaurantId: String?, promotionId: String?) -> Unit,
) {
    var title by remember { mutableStateOf("") }
    // "none", "r:<restaurant id>" or "p:<promotion id>": where a tap on the slide goes.
    var target by remember { mutableStateOf("none") }
    val ready = title.trim().length >= 2
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("Yangi slayd") },
        text = {
            Column(Modifier.heightIn(max = 440.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                OutlinedTextField(value = title, onValueChange = { if (it.length <= 60) title = it }, label = { Text("Sarlavha (mijozga körinmaydi)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text("Bosilganda nima oçilsin?", fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 8.dp))
                Row(Modifier.fillMaxWidth().clickable { target = "none" }, verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = target == "none", onClick = { target = "none" })
                    Text("Heç narsa (faqat yangilik)")
                }
                promos.forEach { p ->
                    Row(Modifier.fillMaxWidth().clickable { target = "p:${p.id}" }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = target == "p:${p.id}", onClick = { target = "p:${p.id}" })
                        Text("Aksiya: ${p.title} (${p.restaurantName})")
                    }
                }
                restaurants.forEach { r ->
                    Row(Modifier.fillMaxWidth().clickable { target = "r:${r.id}" }, verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = target == "r:${r.id}", onClick = { target = "r:${r.id}" })
                        Text("Restoran: ${r.name}")
                    }
                }
                Text(
                    "Slayd öçiq holda qöşiladi. Rasm tanlagaç, uni yoqing.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp),
                )
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && ready, onClick = {
                onCreate(
                    title,
                    if (target.startsWith("r:")) target.removePrefix("r:") else null,
                    if (target.startsWith("p:")) target.removePrefix("p:") else null,
                )
            }) { Text("Rasm tanlaş") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("Bekor qiliş") } },
    )
}
