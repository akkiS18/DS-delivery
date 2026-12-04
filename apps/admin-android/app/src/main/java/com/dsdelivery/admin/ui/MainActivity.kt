package com.dsdelivery.admin.ui

import android.Manifest
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.dsdelivery.admin.AdminApp
import com.dsdelivery.admin.BuildConfig
import com.dsdelivery.admin.core.PinLock
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.service.WatchService
import com.dsdelivery.admin.ui.kit.PrimaryButton

class MainActivity : ComponentActivity() {

    private var readiness by mutableStateOf<Readiness?>(null)
    private var unlocked by mutableStateOf(false)
    /** elapsedRealtime when the screen last went away; null = the app was just started. */
    private var leftAt: Long? = null

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { refreshReadiness() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // No screenshots and no preview in the recent-apps list: the screen shows restaurant phones and order details.
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        val app = application as AdminApp
        setContent {
            DSAdminTheme {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val account by app.session.account.collectAsState()
                    // Re-read when the account changes: a fresh sign-in has no PIN yet.
                    var pinSet by remember(account) { mutableStateOf(app.session.hasPin) }
                    var forceManual by remember { mutableStateOf(false) }
                    when {
                        account == null && BuildConfig.DEBUG && !forceManual -> StagingEnterScreen(
                            onSignedIn = {
                                unlocked = true
                                onSignedIn()
                                startListening()
                            },
                            onManualLogin = { forceManual = true },
                        )
                        account == null -> LoginScreen(onSignedIn = { onSignedIn() })
                        BuildConfig.DEBUG -> MainScreen(readiness = readiness ?: Readiness.read(this), onReadinessChanged = { refreshReadiness() })
                        !pinSet -> PinScreen(create = true, onDone = { pinSet = true; unlocked = true; startListening() })
                        !unlocked -> PinScreen(create = false, onDone = { unlocked = true })
                        else -> MainScreen(readiness = readiness ?: Readiness.read(this), onReadinessChanged = { refreshReadiness() })
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        if (!BuildConfig.DEBUG && PinLock.needsUnlock(leftAt, SystemClock.elapsedRealtime())) unlocked = false
        startListening()
    }

    override fun onResume() {
        super.onResume()
        refreshReadiness()
    }

    override fun onStop() {
        val app = application as AdminApp
        leftAt = SystemClock.elapsedRealtime()
        if (!app.session.duty.value) app.watcher.stop() // off duty: nothing listens in the background
        super.onStop()
    }

    /** Whenever the screen is visible the list is live; on duty, the foreground service also keeps it alive with the screen off. */
    private fun startListening() {
        val app = application as AdminApp
        if (!app.session.isLoggedIn) return
        app.watcher.start()
        WatchService.start(this)
        app.watcher.refreshNow()
    }

    private fun onSignedIn() {
        val app = application as AdminApp
        app.session.setDuty(true)
        if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        refreshReadiness()
        // The listening starts once the PIN is set (see PinScreen(create = true)).
    }

    private fun refreshReadiness() {
        readiness = Readiness.read(this)
    }
}

@Composable
private fun StagingEnterScreen(onSignedIn: () -> Unit, onManualLogin: () -> Unit) {
    val app = AdminApp.instance
    var attempt by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(attempt) {
        busy = true
        error = null
        val device = "${Build.MANUFACTURER} ${Build.MODEL}".trim()
        when (val r = app.repository.stagingEnter(device)) {
            is ApiResult.Ok -> {
                app.session.save(r.data.accessToken, r.data.admin.telegramUserId)
                onSignedIn()
            }
            is ApiResult.Offline -> {
                error = "Sinov serveriga ulanib bölmadi. Internetni tekşiring."
                busy = false
            }
            else -> {
                error = "Sinov kirişi serverda yoqilmagan."
                busy = false
            }
        }
    }

    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (busy) {
            CircularProgressIndicator()
            Spacer(Modifier.height(16.dp))
            Text("Sinov Admin ilovasiga kirilmoqda…", style = MaterialTheme.typography.titleMedium)
        } else {
            Text(error ?: "Xatolik yuz berdi.", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.error)
            Spacer(Modifier.height(16.dp))
            PrimaryButton("Qayta uriniş", onClick = { attempt++ })
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = onManualLogin) { Text("Kod bilan kiriş") }
        }
    }
}
