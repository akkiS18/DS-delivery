package com.dsdelivery.admin.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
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
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.dsdelivery.admin.BuildConfig
import com.dsdelivery.admin.ui.kit.AdminCard
import com.dsdelivery.admin.ui.kit.DetailHeader
import com.dsdelivery.admin.ui.kit.PrimaryButton
import com.google.gson.Gson
import com.google.gson.annotations.SerializedName
import org.json.JSONObject

/** The page's answer: a zone shape, or a restaurant point. */
data class EditorResult(
    @SerializedName("kind") val kind: String?,
    @SerializedName("points") val points: List<List<Double>>?,
    @SerializedName("lat") val lat: Double?,
    @SerializedName("lng") val lng: Double?,
)

/** Where the editor page lives: the server's own Mini App files (apps/customer-miniapp/zone-editor.html), same origin as the API. */
private fun editorUrl(): String = BuildConfig.API_BASE_URL.trimEnd('/') + "/app/zone-editor.html"
private fun editorOrigin(): String = BuildConfig.API_BASE_URL.trimEnd('/') + "/app/"

/**
 * DS Kuryer K1: the zone / restaurant-point map editor. A WebView shows our own page with the offline map; the page draws and checks, this
 * screen saves through the normal admin API. The page gets no token, cannot navigate anywhere else, and its two calls are accepted only while
 * our page is the one loaded. [payload] is the JSON the page's load() reads; [busy] greys out "Saqlaş" while a save is running.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ZoneEditorScreen(title: String, payload: String, busy: Boolean, onBack: () -> Unit, onResult: (EditorResult) -> Unit) {
    BackHandler(onBack = onBack)
    val latestResult by rememberUpdatedState(onResult)
    var web by remember { mutableStateOf<WebView?>(null) }
    var webError by remember { mutableStateOf<String?>(null) }

    Column(Modifier.fillMaxSize()) {
        DetailHeader(title, onBack)
        Box(Modifier.fillMaxWidth().weight(1f)) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { context ->
                    WebView(context).apply {
                        settings.javaScriptEnabled = true
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        settings.domStorageEnabled = true
                        settings.setSupportMultipleWindows(false)
                        settings.javaScriptCanOpenWindowsAutomatically = false
                        webChromeClient = WebChromeClient()
                        webViewClient = object : WebViewClient() {
                            // Only the editor page itself; any link or redirect elsewhere is refused.
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                                !request.url.toString().startsWith(editorUrl())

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
                        val main = Handler(Looper.getMainLooper())
                        addJavascriptInterface(object {
                            @JavascriptInterface fun ready() {
                                main.post {
                                    if (view.url?.startsWith(editorOrigin()) == true) {
                                        webError = null
                                        view.evaluateJavascript("window.dsZoneEditor && window.dsZoneEditor.load(${JSONObject.quote(payload)})", null)
                                    }
                                }
                            }
                            @JavascriptInterface fun save(json: String) {
                                main.post {
                                    if (view.url?.startsWith(editorOrigin()) != true || json.length > 100_000) return@post
                                    val r = runCatching { Gson().fromJson(json, EditorResult::class.java) }.getOrNull() ?: return@post
                                    latestResult(r)
                                }
                            }
                        }, "DSZoneBridge")
                        loadUrl(editorUrl())
                        web = this
                    }
                },
            )
            if (webError != null) {
                Box(Modifier.align(Alignment.Center).padding(24.dp)) {
                    AdminCard {
                        Text(webError ?: "", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                        PrimaryButton(
                            "Qayta uriniş",
                            onClick = {
                                webError = null
                                web?.loadUrl(editorUrl())
                            },
                        )
                    }
                }
            }
        }
    }

    LaunchedEffect(busy, web) {
        web?.evaluateJavascript("window.dsZoneEditor && window.dsZoneEditor.setBusy($busy)", null)
    }
    DisposableEffect(Unit) {
        onDispose {
            web?.apply { removeJavascriptInterface("DSZoneBridge"); stopLoading(); destroy() }
            web = null
        }
    }
}
