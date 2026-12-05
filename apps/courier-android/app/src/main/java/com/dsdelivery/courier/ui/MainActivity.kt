package com.dsdelivery.courier.ui

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.core.LocationTracker
import com.dsdelivery.courier.service.DutyService

class MainActivity : ComponentActivity() {

    private var readiness by mutableStateOf<Readiness?>(null)

    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val app = application as CourierApp
        if (app.session.isLoggedIn && app.session.duty.value) {
            app.location.startUpdates()
            DutyService.start(this)
        }
        refreshReadiness()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as CourierApp
        setContent {
            val lang by app.session.lang.collectAsState()
            DSCourierTheme(lang = lang) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val account by app.session.account.collectAsState()
                    if (account == null) {
                        LoginScreen(onSignedIn = { onSignedIn() })
                    } else {
                        MainScreen(
                            readiness = readiness ?: Readiness.read(this),
                            onAskLocationPermission = { requestRequiredPermissions() },
                            onReadinessChanged = { refreshReadiness() },
                            onSignedOut = { refreshReadiness() },
                        )
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        val app = application as CourierApp
        app.engine.start()
        DutyService.start(this)
        app.engine.refreshNow()
    }

    override fun onResume() {
        super.onResume()
        refreshReadiness()
    }

    override fun onStop() {
        val app = application as CourierApp
        if (!app.session.duty.value) app.engine.stop()
        super.onStop()
    }

    private fun onSignedIn() {
        val app = application as CourierApp
        app.session.setDuty(true)
        requestRequiredPermissions()
        app.engine.start()
        DutyService.start(this)
        refreshReadiness()
    }

    private fun requestRequiredPermissions() {
        val list = buildList {
            addAll(LocationTracker.PERMISSIONS)
            if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
        }
        askPermissions.launch(list.toTypedArray())
    }

    private fun refreshReadiness() {
        readiness = Readiness.read(this)
    }
}
