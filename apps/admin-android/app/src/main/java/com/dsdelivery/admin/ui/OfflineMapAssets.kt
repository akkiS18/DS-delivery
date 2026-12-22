package com.dsdelivery.admin.ui

import android.content.Context
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView

internal const val OFFLINE_MAP_ASSET_PATH = "map/paxtachi.pmtiles"
internal const val OFFLINE_MAP_URL_SUFFIX = "/app/map/paxtachi.pmtiles"

/** Returns true when a WebView request targets the bundled Paxtachi PMTiles map archive via GET. */
internal fun isBundledMapAssetRequest(url: String?, method: String?, apiBaseUrl: String): Boolean {
    if (url.isNullOrBlank()) return false
    if (!method.isNullOrEmpty() && !method.equals("GET", ignoreCase = true)) return false
    val cleanUrl = url.substringBefore('#').substringBefore('?')
    return cleanUrl == apiBaseUrl.trimEnd('/') + OFFLINE_MAP_URL_SUFFIX
}

/** Serves the bundled PMTiles archive from APK assets so the map opens immediately without a mobile download. */
internal fun interceptBundledMapAsset(
    context: Context,
    request: WebResourceRequest,
    apiBaseUrl: String,
): WebResourceResponse? {
    if (!isBundledMapAssetRequest(request.url?.toString(), request.method, apiBaseUrl)) return null
    val stream = runCatching { context.applicationContext.assets.open(OFFLINE_MAP_ASSET_PATH) }.getOrNull() ?: return null
    return WebResourceResponse(
        "application/octet-stream",
        null,
        200,
        "OK",
        mapOf("Cache-Control" to "no-store"),
        stream,
    )
}

/** The map page has this long to report ready() before the screen offers "Qayta uriniş". */
internal const val MAP_READY_TIMEOUT_MS = 25_000L

/**
 * A WebView made in AndroidView gets WRAP_CONTENT, and Chromium then lays the page out with a viewport height of ZERO: our map pages fill the
 * viewport, so the map was drawn zero pixels high and only the empty page colour was visible. MATCH_PARENT gives the page its real height.
 */
internal fun WebView.fillParent() {
    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
}

private const val BUNDLED_PAGES_DIR = "mapweb/"
private val BUNDLED_PAGE_PATH = Regex("^(?:(?:courier-map|zone-editor)\\.html|assets/[A-Za-z0-9_.-]+\\.(?:js|mjs|css))$")

/** Path inside the bundled map pages for a GET of our own /app/ address, or null when the request is not one of them. */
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

/** The same rules the server sends with these pages. */
private const val PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; " +
    "connect-src 'self'; base-uri 'none'; form-action 'none'; worker-src 'self' blob:; child-src 'self' blob:"

/** Everything the map screens need (page, scripts, map file) comes from the APK; what is not in it goes to the server as before. */
internal fun interceptMapRequest(context: Context, request: WebResourceRequest, apiBaseUrl: String): WebResourceResponse? {
    interceptBundledMapAsset(context, request, apiBaseUrl)?.let { return it }
    val path = bundledPagePath(request.url?.toString(), request.method, apiBaseUrl) ?: return null
    val stream = runCatching { context.applicationContext.assets.open(BUNDLED_PAGES_DIR + path) }.getOrNull() ?: return null
    return WebResourceResponse(bundledPageMime(path), "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store", "Content-Security-Policy" to PAGE_CSP), stream)
}
