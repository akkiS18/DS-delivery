package com.dsdelivery.admin.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.BuildConfig
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.BoardCourierDto
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DsIcons
import com.dsdelivery.admin.ui.kit.IconAction
import com.dsdelivery.admin.ui.kit.EmptyState
import com.dsdelivery.admin.ui.kit.ListPlaceholder
import com.dsdelivery.admin.ui.kit.Notice
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.dsdelivery.admin.ui.kit.StatusChip
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Our own map page (apps/customer-miniapp/courier-map.html), same origin as the API, like the zone editor. */
private fun courierMapUrl(): String = BuildConfig.API_BASE_URL.trimEnd('/') + "/app/courier-map.html"
private fun courierMapOrigin(): String = BuildConfig.API_BASE_URL.trimEnd('/') + "/app/"

private enum class BoardViewMode { MAP, LIST }

/**
 * K8 (owner 2026-12-08): Full-screen Live Map ("Xarita") with instant Xarita <-> Ro'yxat toggle and floating courier bottom sheet.
 * WebView stays mounted across toggles so switching back and forth never reloads map tiles. Polled every 5 s; the page draws the way between two positions.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
internal fun CourierBoardSection(visible: Boolean = true) {
    val app = AdminApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    var viewMode by rememberSaveable { mutableStateOf(BoardViewMode.MAP) }
    var board by remember { mutableStateOf(app.cache.courierBoard) }
    var offline by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var web by remember { mutableStateOf<WebView?>(null) }
    var pageReady by remember { mutableStateOf(false) }
    var webError by remember { mutableStateOf<String?>(null) }
    val latestBoard by rememberUpdatedState(board)
    val gate = remember { LoadGate() }
    val bridgeHandler = remember { Handler(Looper.getMainLooper()) }
    val lifecycleOwner = LocalLifecycleOwner.current

    suspend fun load(force: Boolean = false) {
        gate.run(force) {
            when (val r = app.repository.courierBoard()) {
                is ApiResult.Ok -> { board = r.data; app.cache.courierBoard = r.data; offline = false }
                is ApiResult.Unauthorized -> app.watcher.signOutLocally()
                else -> offline = true
            }
        }
    }

    fun manualRefresh() {
        if (refreshing) return
        refreshing = true
        scope.launch {
            try { load(force = true) } finally { refreshing = false }
        }
    }

    LifecyclePollEffect(intervalMs = 5_000, enabled = visible) { load() }

    LaunchedEffect(visible, web) {
        if (visible) web?.onResume() else web?.onPause()
    }

    // A slow or broken link must end in a message with a button, never in an endless grey screen.
    LaunchedEffect(pageReady, webError, visible, web) {
        if (visible && web != null && !pageReady && webError == null) {
            delay(MAP_READY_TIMEOUT_MS)
            webError = "Xarita uzoq yuklanyapti. Internetni tekşirib, qayta urinib köring."
        }
    }

    BackHandler(enabled = visible && selectedId != null) { selectedId = null }
    BackHandler(enabled = visible && selectedId == null && viewMode == BoardViewMode.LIST) { viewMode = BoardViewMode.MAP }
    LaunchedEffect(board, pageReady, web) {
        val b = board ?: return@LaunchedEffect
        if (pageReady) web?.evaluateJavascript("window.dsCourierMap && window.dsCourierMap.load(${JSONObject.quote(courierMapPayload(b))})", null)
    }

    fun callPhone(phone: String) {
        runCatching {
            context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:${dialable(phone)}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    val b = board
    val selectedCourier = b?.couriers?.firstOrNull { it.id == selectedId }

    Box(Modifier.fillMaxSize()) {
        // Layer 1: Full-screen live map kept mounted across Map <-> List switches
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    fillParent()
                    settings.javaScriptEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.domStorageEnabled = true
                    settings.setSupportMultipleWindows(false)
                    settings.javaScriptCanOpenWindowsAutomatically = false
                    webChromeClient = WebChromeClient()
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                            !request.url.toString().startsWith(courierMapUrl())

                        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                            interceptMapRequest(ctx, request, BuildConfig.API_BASE_URL) ?: super.shouldInterceptRequest(view, request)

                        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                            webError = null
                        }

                        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                            if (request.isForMainFrame) webError = "Xarita oçilmadi. Internetni tekşiring."
                        }

                        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                            if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                                webError = "Xarita oçilmadi (${errorResponse.statusCode})."
                            }
                        }
                    }
                    val view = this
                    addJavascriptInterface(object {
                        @JavascriptInterface fun ready() {
                            bridgeHandler.post {
                                if (view.url?.startsWith(courierMapOrigin()) == true) {
                                    webError = null
                                    pageReady = true
                                }
                            }
                        }
                        @JavascriptInterface fun select(id: String) {
                            bridgeHandler.post {
                                if (view.url?.startsWith(courierMapOrigin()) != true || id.length > 40) return@post
                                selectedId = id
                                val index = latestBoard?.couriers?.indexOfFirst { it.id == id } ?: -1
                                if (index >= 0 && viewMode == BoardViewMode.LIST) {
                                    scope.launch { listState.animateScrollToItem(index) }
                                }
                            }
                        }
                    }, "DSCourierMapBridge")
                    loadUrl(courierMapUrl())
                    web = this
                }
            },
        )

        // Layer 2: Floating top status pill + Xarita|Röyxat toggle & bottom sheet in MAP mode
        if (viewMode == BoardViewMode.MAP) {
            if (webError != null) {
                Box(Modifier.align(Alignment.Center).padding(24.dp)) {
                    AdminCard {
                        Text(webError ?: "", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                        PrimaryButton(
                            "Qayta uriniş",
                            onClick = {
                                webError = null
                                pageReady = false
                                web?.loadUrl(courierMapUrl())
                            },
                        )
                    }
                }
            } else if (!pageReady) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    shadowElevation = 4.dp,
                    modifier = Modifier.align(Alignment.Center),
                ) {
                    Row(
                        Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text("Xarita yuklanmoqda…", style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }

            Row(
                Modifier.fillMaxWidth().align(Alignment.TopCenter).padding(12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = if (offline && b == null) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primary,
                    contentColor = if (offline && b == null) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onPrimary,
                    shadowElevation = 4.dp,
                ) {
                    val statusLabel = when {
                        b != null -> "Işda: ${b.totals.onDuty} • Yetkazmoqda: ${b.totals.delivering}"
                        offline -> "Ulaniş yöq"
                        else -> "Yuklanmoqda…"
                    }
                    Text(
                        statusLabel,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
                BoardModeToggle(mode = viewMode, onSelect = { viewMode = it })
            }

            Box(Modifier.fillMaxWidth().align(Alignment.BottomCenter).padding(12.dp)) {
                if (selectedCourier != null) {
                    CourierBoardCard(
                        c = selectedCourier,
                        selected = false,
                        onShow = {
                            web?.evaluateJavascript("window.dsCourierMap && window.dsCourierMap.focus(${JSONObject.quote(selectedCourier.id)})", null)
                        },
                        onCall = { callPhone(selectedCourier.phone) },
                        onClose = { selectedId = null },
                    )
                } else if (b != null) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.surface,
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        shadowElevation = 6.dp,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Column(Modifier.weight(1f)) {
                                if (offline) {
                                    Text("Ulaniş yöq — ma’lumot eskirgan", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
                                }
                                Text(
                                    "Hisobda: ${somText(b.totals.cardEarningDueSom)} • DS: ${somText(b.totals.dsShareDebtSom)}",
                                    style = MaterialTheme.typography.bodySmall.merge(AmountStyle),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Text(
                                    "Tölanadi: ${somText(b.totals.netPayoutDueSom)}",
                                    style = MaterialTheme.typography.titleSmall.merge(AmountStyle),
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            PrimaryButton("Röyxat", onClick = { viewMode = BoardViewMode.LIST }, modifier = Modifier.width(104.dp))
                        }
                    }
                } else if (offline) {
                    Notice("Ulaniş yöq — kuryerlar yuklanmadi", Tone.WARN)
                }
            }
        }

        // Layer 3: Full-screen LIST mode overlay
        if (viewMode == BoardViewMode.LIST) {
            Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                Column(Modifier.fillMaxSize()) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            if (b != null) {
                                Text(
                                    "Işda: ${b.totals.onDuty} • Yetkazmoqda: ${b.totals.delivering} • Faol: ${b.totals.activeOrders}",
                                    style = MaterialTheme.typography.titleSmall,
                                )
                                Text(
                                    "Hisobda: ${somText(b.totals.cardEarningDueSom)} • DS: ${somText(b.totals.dsShareDebtSom)} • Tölanadi: ${somText(b.totals.netPayoutDueSom)}",
                                    style = MaterialTheme.typography.bodySmall.merge(AmountStyle),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            } else {
                                Text("Kuryerlar röyxati", style = MaterialTheme.typography.titleSmall)
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                        BoardModeToggle(mode = viewMode, onSelect = { viewMode = it })
                    }

                    PullRefresh(onRefresh = { manualRefresh() }, refreshing = refreshing, modifier = Modifier.weight(1f).fillMaxWidth()) {
                        LazyColumn(
                            Modifier.fillMaxSize(),
                            state = listState,
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (offline) item(contentType = "notice") { Notice("Ulaniş yöq — ma’lumot eskirgan bölişi mumkin", Tone.WARN) }
                            if (b == null) {
                                item(contentType = "placeholder") { ListPlaceholder(offline) { manualRefresh() } }
                            } else if (b.couriers.isEmpty()) {
                                item(contentType = "empty") { EmptyState("Hali kuryer yöq", hint = "«Kuryerlar» bölimida kuryer qöşing.") }
                            } else {
                                items(b.couriers, key = { it.id }, contentType = { "courier" }) { c ->
                                    CourierBoardCard(
                                        c = c,
                                        selected = c.id == selectedId,
                                        onShow = {
                                            selectedId = c.id
                                            viewMode = BoardViewMode.MAP
                                            web?.evaluateJavascript("window.dsCourierMap && window.dsCourierMap.focus(${JSONObject.quote(c.id)})", null)
                                        },
                                        onCall = { callPhone(c.phone) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    DisposableEffect(lifecycleOwner, web) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> web?.onResume()
                Lifecycle.Event.ON_PAUSE -> web?.onPause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    DisposableEffect(Unit) {
        onDispose {
            bridgeHandler.removeCallbacksAndMessages(null)
            web?.apply { removeJavascriptInterface("DSCourierMapBridge"); stopLoading(); destroy() }
            web = null
        }
    }
}

@Composable
private fun BoardModeToggle(mode: BoardViewMode, onSelect: (BoardViewMode) -> Unit) {
    Surface(
        shape = RoundedCornerShape(50),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        shadowElevation = 4.dp,
    ) {
        Row(Modifier.padding(3.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            listOf(BoardViewMode.MAP to "Xarita", BoardViewMode.LIST to "Röyxat").forEach { (m, label) ->
                val active = mode == m
                Surface(
                    shape = RoundedCornerShape(50),
                    color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
                    contentColor = if (active) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.clickable { onSelect(m) },
                ) {
                    Box(Modifier.heightIn(min = 36.dp).padding(horizontal = 12.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
                        Text(
                            label,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CourierBoardCard(
    c: BoardCourierDto,
    selected: Boolean,
    onShow: () -> Unit,
    onCall: () -> Unit,
    onClose: (() -> Unit)? = null,
) {
    val (stateText, stateTone) = boardStateLabel(c.state)
    AdminCard(onClick = if (c.position != null && onClose == null) onShow else null, highlight = if (selected) Tone.INFO else null) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(c.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            StatusChip(stateText, stateTone)
            if (onClose != null) {
                TextButton(onClick = onClose) { Text("Yopiş") }
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            StatusChip(transportLabel(c.transport), Tone.NEUTRAL)
            c.position?.let { p -> StatusChip(gpsAgeText(p.ageSec), if (p.ageSec > 180) Tone.WARN else Tone.OK) }
            if (c.position == null && c.state != "OFF" && c.state != "BLOCKED") StatusChip("GPS yöq", Tone.WARN)
            blockText(c.blockedUntil)?.let { StatusChip(it, Tone.URGENT) }
            dutyOffText(c.dutyOffReason)?.let { StatusChip(it, Tone.WARN) }
        }
        c.active.forEach { a ->
            Text(
                "#${a.orderCode} • ${a.restaurantName} • ${if (a.status == "PICKED_UP") "taom unda, yölda" else "restoranga ketyapti"}",
                style = MaterialTheme.typography.bodyMedium,
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    "Hisobida: ${somText(c.money.cardEarningDueSom)} • DS haqi: ${somText(c.money.dsShareDebtSom)}",
                    style = MaterialTheme.typography.bodyMedium.merge(AmountStyle),
                )
                Text(
                    "Tölanadi: ${somText(c.money.netPayoutDueSom)} • Bugun topdi: ${somText(c.money.earnedTodaySom)}",
                    style = MaterialTheme.typography.bodySmall.merge(AmountStyle),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (c.position != null) IconAction(DsIcons.Map, "Xaritada körsatiş", onShow)
            IconAction(DsIcons.Phone, "Kuryerga qönğiroq", onCall)
        }
    }
}
