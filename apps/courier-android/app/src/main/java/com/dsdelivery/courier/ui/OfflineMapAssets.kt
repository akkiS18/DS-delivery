package com.dsdelivery.courier.ui

import android.content.Context
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView

internal const val OFFLINE_MAP_ASSET_PATH = "map/paxtachi.pmtiles"
internal const val OFFLINE_MAP_URL_SUFFIX = "/app/map/paxtachi.pmtiles"

internal const val OFFLINE_ROADS_ASSET_PATH = "map/paxtachi-roads.json"
internal const val OFFLINE_ROADS_URL_SUFFIX = "/app/map/paxtachi-roads.json"

internal const val OFFLINE_PLACES_ASSET_PATH = "map/paxtachi-places.json"
internal const val OFFLINE_PLACES_URL_SUFFIX = "/app/map/paxtachi-places.json"

internal const val MAP_READY_TIMEOUT_MS = 25_000L

private const val BUNDLED_PAGES_DIR = "mapweb/"
private val BUNDLED_PAGE_PATH = Regex("^(?:courier-route\\.html|assets/[A-Za-z0-9_.-]+\\.(?:js|mjs|css))$")

private const val PAGE_CSP =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob: https://server.arcgisonline.com; font-src 'self' data:; " +
        "connect-src 'self' https://server.arcgisonline.com; base-uri 'none'; form-action 'none'; " +
        "worker-src 'self' blob:; child-src 'self' blob:"

/** Returns true when a WebView request targets a bundled binary/data map asset via GET. */
internal fun bundledDataAssetPath(url: String?, method: String?, apiBaseUrl: String): Pair<String, String>? {
    if (url.isNullOrBlank()) return null
    if (!method.isNullOrEmpty() && !method.equals("GET", ignoreCase = true)) return null
    val base = apiBaseUrl.trimEnd('/')
    val cleanUrl = url.substringBefore('#').substringBefore('?')
    return when (cleanUrl) {
        base + OFFLINE_MAP_URL_SUFFIX -> OFFLINE_MAP_ASSET_PATH to "application/octet-stream"
        base + OFFLINE_ROADS_URL_SUFFIX -> OFFLINE_ROADS_ASSET_PATH to "application/json"
        base + OFFLINE_PLACES_URL_SUFFIX -> OFFLINE_PLACES_ASSET_PATH to "application/json"
        else -> null
    }
}

/** Path inside the bundled courier route page for a GET of our own /app/ address, or null otherwise. */
internal fun bundledPagePath(url: String?, method: String?, apiBaseUrl: String): String? {
    if (url.isNullOrBlank()) return null
    if (!method.isNullOrEmpty() && !method.equals("GET", ignoreCase = true)) return null
    val origin = apiBaseUrl.trimEnd('/') + "/app/"
    val clean = url.substringBefore('#').substringBefore('?')
    if (!clean.startsWith(origin)) return null
    return clean.removePrefix(origin).takeIf { BUNDLED_PAGE_PATH.matches(it) && ".." !in it }
}

internal fun bundledPageMime(path: String): String = when (path.substringAfterLast('.')) {
    "html" -> "text/html"
    "css" -> "text/css"
    else -> "text/javascript"
}

/** Serves courier-route.html, its JS/CSS chunks, paxtachi.pmtiles, and paxtachi-roads.json directly from APK assets. */
internal fun interceptMapRequest(context: Context, request: WebResourceRequest, apiBaseUrl: String): WebResourceResponse? {
    bundledDataAssetPath(request.url?.toString(), request.method, apiBaseUrl)?.let { (assetPath, mime) ->
        val stream = runCatching { context.applicationContext.assets.open(assetPath) }.getOrNull() ?: return null
        return WebResourceResponse(mime, null, 200, "OK", mapOf("Cache-Control" to "no-store"), stream)
    }
    val path = bundledPagePath(request.url?.toString(), request.method, apiBaseUrl) ?: return null
    val stream = runCatching { context.applicationContext.assets.open(BUNDLED_PAGES_DIR + path) }.getOrNull() ?: return null
    return WebResourceResponse(
        bundledPageMime(path),
        "utf-8",
        200,
        "OK",
        mapOf("Cache-Control" to "no-store", "Content-Security-Policy" to PAGE_CSP),
        stream,
    )
}

/** Gives the WebView real viewport dimensions inside Compose AndroidView. */
internal fun WebView.fillParent() {
    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
}
