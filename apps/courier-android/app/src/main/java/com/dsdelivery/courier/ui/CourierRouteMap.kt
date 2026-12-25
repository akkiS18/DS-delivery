package com.dsdelivery.courier.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.dsdelivery.courier.BuildConfig
import com.dsdelivery.courier.core.GeoFix
import com.dsdelivery.courier.data.DeliveryDto
import com.dsdelivery.courier.data.LandmarkDto
import com.dsdelivery.courier.data.OfferDto
import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonNull
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import kotlinx.coroutines.delay

private val routeGson = Gson()
private const val MIN_BEARING_SPEED_MPS = 1f

data class RouteStats(
    val distanceM: Int,
    val etaMin: Int,
    val deliveryId: String?,
    val fallbackStraight: Boolean,
)

@Stable
class CourierRouteMapController {
    internal var onRecenter: (() -> Unit)? = null
    internal var onFitRoute: (() -> Unit)? = null
    internal var onPick: ((Boolean, Double?, Double?) -> Unit)? = null

    fun recenter() {
        onRecenter?.invoke()
    }

    fun fitRoute() {
        onFitRoute?.invoke()
    }

    /** Shows the pin of a new address over [lat], [lng] (null = where the map is now). */
    fun startPick(lat: Double?, lng: Double?) {
        onPick?.invoke(true, lat, lng)
    }

    fun stopPick() {
        onPick?.invoke(false, null, null)
    }
}

internal fun parseRouteStats(json: String?): RouteStats? {
    if (json.isNullOrBlank()) return null
    return runCatching {
        val el = JsonParser.parseString(json)
        if (!el.isJsonObject) return null
        val obj = el.asJsonObject
        val distEl = obj.get("distanceM") ?: return null
        val etaEl = obj.get("etaMin") ?: return null
        if (!distEl.isJsonPrimitive || !etaEl.isJsonPrimitive) return null
        val dist = distEl.asInt
        val eta = etaEl.asInt
        if (dist < 0 || eta < 0) return null
        val delEl = obj.get("deliveryId")
        val delId = if (delEl != null && delEl.isJsonPrimitive) delEl.asString.takeIf { it.isNotEmpty() } else null
        val fallbackEl = obj.get("fallbackStraight")
        val fallback = fallbackEl != null && fallbackEl.isJsonPrimitive && fallbackEl.asBoolean
        RouteStats(
            distanceM = dist,
            etaMin = eta,
            deliveryId = delId,
            fallbackStraight = fallback,
        )
    }.getOrNull()
}

private fun pointJson(lat: Double?, lng: Double?, label: String?): JsonElement {
    if (lat == null || lng == null || !lat.isFinite() || !lng.isFinite()) return JsonNull.INSTANCE
    return JsonObject().apply {
        addProperty("lat", lat)
        addProperty("lng", lng)
        if (!label.isNullOrBlank()) addProperty("label", label)
    }
}

internal fun buildCourierRoutePayload(
    fix: GeoFix?,
    transport: String,
    offer: OfferDto?,
    activeDeliveries: List<DeliveryDto>,
    selectedDeliveryId: String?,
    bottomInsetPx: Int,
): String {
    val root = JsonObject()
    if (fix != null && fix.lat.isFinite() && fix.lng.isFinite()) {
        root.add(
            "courier",
            JsonObject().apply {
                addProperty("lat", fix.lat)
                addProperty("lng", fix.lng)
                // Below walking pace GPS direction is random: the page then keeps the last one.
                val moving = fix.speedMps == null || fix.speedMps >= MIN_BEARING_SPEED_MPS
                if (moving && fix.bearing != null && fix.bearing.isFinite()) addProperty("bearing", fix.bearing.toDouble())
            },
        )
    } else {
        root.add("courier", JsonNull.INSTANCE)
    }
    root.addProperty("transport", transport)
    if (offer != null) {
        root.add(
            "offer",
            JsonObject().apply {
                addProperty("id", offer.id)
                addProperty("orderCode", offer.orderCode)
                add("restaurant", pointJson(offer.restaurant.lat, offer.restaurant.lng, offer.restaurant.name))
                add("customer", pointJson(offer.delivery.lat, offer.delivery.lng, "#${offer.orderCode}"))
            },
        )
    } else {
        root.add("offer", JsonNull.INSTANCE)
    }
    val arr = JsonArray()
    for (d in activeDeliveries) {
        arr.add(
            JsonObject().apply {
                addProperty("id", d.id)
                addProperty("orderCode", d.orderCode)
                addProperty("status", d.status)
                add("restaurant", pointJson(d.restaurant.lat, d.restaurant.lng, d.restaurant.name))
                add("customer", pointJson(d.delivery.lat, d.delivery.lng, "#${d.orderCode}"))
            },
        )
    }
    root.add("activeDeliveries", arr)
    if (!selectedDeliveryId.isNullOrBlank()) root.addProperty("selectedDeliveryId", selectedDeliveryId)
    else root.add("selectedDeliveryId", JsonNull.INSTANCE)
    root.addProperty("bottomInsetPx", bottomInsetPx.coerceAtLeast(0))
    return root.toString()
}

internal fun buildLandmarksPayload(landmarks: List<LandmarkDto>): String {
    val arr = JsonArray()
    for (l in landmarks) {
        if (!l.lat.isFinite() || !l.lng.isFinite() || l.name.isBlank()) continue
        arr.add(
            JsonObject().apply {
                addProperty("id", l.id)
                addProperty("name", l.name)
                addProperty("kind", l.kind)
                addProperty("lat", l.lat)
                addProperty("lng", l.lng)
            },
        )
    }
    return JsonObject().apply { add("landmarks", arr) }.toString()
}

private fun courierRouteUrl(): String = BuildConfig.API_BASE_URL.trimEnd('/') + "/app/courier-route.html"
private fun courierRouteOrigin(): String = BuildConfig.API_BASE_URL.trimEnd('/') + "/app/"

@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
@Composable
internal fun CourierRouteMap(
    visible: Boolean,
    payloadJson: String,
    satellite: Boolean,
    landmarksJson: String?,
    controller: CourierRouteMapController,
    reloadNonce: Int,
    onReady: () -> Unit,
    onUnavailable: () -> Unit,
    onSelectDelivery: (String) -> Unit,
    onRouteStats: (RouteStats?) -> Unit,
    onFollowChanged: (Boolean) -> Unit,
    onPicked: (Double, Double) -> Unit,
    modifier: Modifier = Modifier,
) {
    var web by remember { mutableStateOf<WebView?>(null) }
    var pageReady by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val bridgeHandler = remember { Handler(Looper.getMainLooper()) }
    val lifecycleOwner = LocalLifecycleOwner.current

    val onReadyState by rememberUpdatedState(onReady)
    val onUnavailableState by rememberUpdatedState(onUnavailable)
    val onSelectState by rememberUpdatedState(onSelectDelivery)
    val onStatsState by rememberUpdatedState(onRouteStats)
    val onPickedState by rememberUpdatedState(onPicked)
    val onFollowState by rememberUpdatedState(onFollowChanged)

    LaunchedEffect(visible, web) {
        if (visible) web?.onResume() else web?.onPause()
    }

    LaunchedEffect(reloadNonce) {
        if (reloadNonce > 0) {
            failed = false
            pageReady = false
            web?.loadUrl(courierRouteUrl())
        }
    }

    LaunchedEffect(pageReady, failed, visible, web, reloadNonce) {
        if (visible && web != null && !pageReady && !failed) {
            delay(MAP_READY_TIMEOUT_MS)
            if (!pageReady) {
                failed = true
                onUnavailableState()
            }
        }
    }

    LaunchedEffect(payloadJson, pageReady, web) {
        if (pageReady) {
            web?.evaluateJavascript("window.dsCourierRoute && window.dsCourierRoute.update(${routeGson.toJson(payloadJson)})", null)
        }
    }

    LaunchedEffect(satellite, pageReady, web) {
        if (pageReady) {
            web?.evaluateJavascript("window.dsCourierRoute && window.dsCourierRoute.setSatellite($satellite)", null)
        }
    }

    LaunchedEffect(landmarksJson, pageReady, web) {
        if (pageReady && !landmarksJson.isNullOrBlank()) {
            web?.evaluateJavascript("window.dsCourierRoute && window.dsCourierRoute.setLandmarks(${routeGson.toJson(landmarksJson)})", null)
        }
    }

    DisposableEffect(controller, web) {
        controller.onRecenter = {
            web?.evaluateJavascript("window.dsCourierRoute && window.dsCourierRoute.recenter()", null)
        }
        controller.onFitRoute = {
            web?.evaluateJavascript("window.dsCourierRoute && window.dsCourierRoute.fitRoute()", null)
        }
        controller.onPick = { on, lat, lng ->
            web?.evaluateJavascript("window.dsCourierRoute && window.dsCourierRoute.setPick($on, $lat, $lng)", null)
        }
        onDispose {
            controller.onPick = null
            controller.onRecenter = null
            controller.onFitRoute = null
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                fillParent()
                setOnTouchListener { v, event ->
                    when (event.actionMasked) {
                        MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> v.parent?.requestDisallowInterceptTouchEvent(true)
                        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> v.parent?.requestDisallowInterceptTouchEvent(false)
                    }
                    false
                }
                settings.javaScriptEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.domStorageEnabled = true
                settings.setSupportMultipleWindows(false)
                settings.javaScriptCanOpenWindowsAutomatically = false
                webChromeClient = WebChromeClient()
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                        !request.url.toString().startsWith(courierRouteUrl())

                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                        interceptMapRequest(ctx, request, BuildConfig.API_BASE_URL) ?: super.shouldInterceptRequest(view, request)

                    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                        failed = false
                    }

                    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                        if (request.isForMainFrame) {
                            failed = true
                            onUnavailableState()
                        }
                    }

                    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                        if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                            failed = true
                            onUnavailableState()
                        }
                    }
                }
                val view = this
                addJavascriptInterface(
                    object {
                        private fun sameOrigin(): Boolean = view.url?.startsWith(courierRouteOrigin()) == true

                        @JavascriptInterface
                        fun ready() {
                            bridgeHandler.post {
                                if (sameOrigin()) {
                                    failed = false
                                    pageReady = true
                                    onReadyState()
                                }
                            }
                        }

                        @JavascriptInterface
                        fun failed(@Suppress("UNUSED_PARAMETER") reason: String) {
                            bridgeHandler.post {
                                if (sameOrigin()) {
                                    failed = true
                                    onUnavailableState()
                                }
                            }
                        }

                        @JavascriptInterface
                        fun selectDelivery(deliveryId: String) {
                            bridgeHandler.post {
                                if (sameOrigin() && deliveryId.length <= 40) {
                                    onSelectState(deliveryId)
                                }
                            }
                        }

                        @JavascriptInterface
                        fun routeStats(json: String) {
                            bridgeHandler.post {
                                if (sameOrigin()) {
                                    onStatsState(parseRouteStats(json))
                                }
                            }
                        }

                        @JavascriptInterface
                        fun picked(lat: Double, lng: Double) {
                            bridgeHandler.post {
                                if (sameOrigin() && lat.isFinite() && lng.isFinite()) onPickedState(lat, lng)
                            }
                        }

                        @JavascriptInterface
                        fun followChanged(following: Boolean) {
                            bridgeHandler.post {
                                if (sameOrigin()) {
                                    onFollowState(following)
                                }
                            }
                        }
                    },
                    "DSCourierRouteBridge",
                )
                loadUrl(courierRouteUrl())
                web = this
            }
        },
    )

    DisposableEffect(lifecycleOwner, web) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> if (visible) web?.onResume()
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
            web?.apply {
                removeJavascriptInterface("DSCourierRouteBridge")
                stopLoading()
                destroy()
            }
            web = null
        }
    }
}
