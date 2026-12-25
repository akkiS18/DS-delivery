package uz.ds.recorder

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.DisplayMetrics
import android.view.View
import android.widget.Button
import android.widget.RadioButton
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

/** The single screen: start/stop button, microphone + quality + countdown options, and the "Show taps" hint. */
class MainActivity : Activity() {

    private companion object {
        const val REQ_PERMISSIONS = 10
        const val REQ_CAPTURE = 11
        const val PREFS = "settings"
        const val COUNTDOWN_SECONDS = 3
        /** Time for the app to slide away before the first frame is recorded. */
        const val HIDE_DELAY_MS = 700L
    }

    private lateinit var startButton: Button
    private lateinit var statusText: TextView
    private lateinit var micSwitch: Switch
    private lateinit var countdownSwitch: Switch
    private lateinit var q1080: RadioButton
    private lateinit var q720: RadioButton
    private lateinit var countdownOverlay: TextView

    private val handler = Handler(Looper.getMainLooper())
    private var countingDown = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        startButton = findViewById(R.id.start_button)
        statusText = findViewById(R.id.status_text)
        micSwitch = findViewById(R.id.mic_switch)
        countdownSwitch = findViewById(R.id.countdown_switch)
        q1080 = findViewById(R.id.quality_1080)
        q720 = findViewById(R.id.quality_720)
        countdownOverlay = findViewById(R.id.countdown_overlay)

        val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
        micSwitch.isChecked = prefs.getBoolean("mic", false)
        countdownSwitch.isChecked = prefs.getBoolean("countdown", true)
        if (prefs.getInt("quality", 1080) == 720) q720.isChecked = true else q1080.isChecked = true

        micSwitch.setOnCheckedChangeListener { _, on -> prefs.edit().putBoolean("mic", on).apply() }
        countdownSwitch.setOnCheckedChangeListener { _, on -> prefs.edit().putBoolean("countdown", on).apply() }
        q1080.setOnCheckedChangeListener { _, on -> if (on) prefs.edit().putInt("quality", 1080).apply() }
        q720.setOnCheckedChangeListener { _, on -> if (on) prefs.edit().putInt("quality", 720).apply() }

        startButton.setOnClickListener { onMainButton() }
        findViewById<Button>(R.id.dev_options_button).setOnClickListener { openDeveloperOptions() }
    }

    override fun onResume() {
        super.onResume()
        RecorderService.listener = { updateUi() }
        updateUi()
    }

    override fun onPause() {
        RecorderService.listener = null
        super.onPause()
    }

    private fun updateUi() {
        val state = RecorderService.state
        val busy = state != RecorderService.State.IDLE
        startButton.setText(
            when (state) {
                RecorderService.State.IDLE -> R.string.start
                RecorderService.State.ARMED -> R.string.preparing
                RecorderService.State.RECORDING -> R.string.stop
            },
        )
        startButton.setBackgroundResource(if (busy) R.drawable.btn_stop else R.drawable.btn_start)
        statusText.setText(
            when (state) {
                RecorderService.State.IDLE -> R.string.status_idle
                RecorderService.State.ARMED -> R.string.status_armed
                RecorderService.State.RECORDING -> R.string.status_recording
            },
        )
        micSwitch.isEnabled = !busy
        countdownSwitch.isEnabled = !busy
        q1080.isEnabled = !busy
        q720.isEnabled = !busy
    }

    private fun onMainButton() {
        if (countingDown) return
        if (RecorderService.state != RecorderService.State.IDLE) {
            startService(RecorderService.stopIntent(this))
            return
        }
        val missing = mutableListOf<String>()
        if (micSwitch.isChecked && !granted(Manifest.permission.RECORD_AUDIO)) missing += Manifest.permission.RECORD_AUDIO
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) {
            missing += Manifest.permission.POST_NOTIFICATIONS
        }
        if (Build.VERSION.SDK_INT <= 28 && !granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            missing += Manifest.permission.WRITE_EXTERNAL_STORAGE
        }
        if (missing.isEmpty()) askScreenConsent() else requestPermissions(missing.toTypedArray(), REQ_PERMISSIONS)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_PERMISSIONS) return
        if (Build.VERSION.SDK_INT <= 28 && !granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            toast(getString(R.string.need_storage))
            return
        }
        if (micSwitch.isChecked && !granted(Manifest.permission.RECORD_AUDIO)) {
            micSwitch.isChecked = false
            toast(getString(R.string.mic_denied))
        }
        // Notifications refused: recording still works, only the "To'xtatish" button in the shade is missing.
        askScreenConsent()
    }

    private fun askScreenConsent() {
        val mpm = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        try {
            startActivityForResult(mpm.createScreenCaptureIntent(), REQ_CAPTURE)
        } catch (e: ActivityNotFoundException) {
            toast(getString(R.string.err_start))
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_CAPTURE) return
        if (resultCode != RESULT_OK || data == null) {
            toast(getString(R.string.err_no_consent))
            return
        }
        val countdownMs = if (countdownSwitch.isChecked) COUNTDOWN_SECONDS * 1000L else 0L
        val (screenW, screenH) = screenSize()
        val intent = Intent(this, RecorderService::class.java)
            .setAction(RecorderService.ACTION_START)
            .putExtra(RecorderService.EXTRA_RESULT_CODE, resultCode)
            .putExtra(RecorderService.EXTRA_RESULT_DATA, data)
            .putExtra(RecorderService.EXTRA_SCREEN_W, screenW)
            .putExtra(RecorderService.EXTRA_SCREEN_H, screenH)
            .putExtra(RecorderService.EXTRA_DPI, resources.displayMetrics.densityDpi)
            .putExtra(RecorderService.EXTRA_TARGET_SHORT, if (q720.isChecked) 720 else 1080)
            .putExtra(RecorderService.EXTRA_MIC, micSwitch.isChecked)
            .putExtra(RecorderService.EXTRA_DELAY_MS, countdownMs + HIDE_DELAY_MS)
        // Android 14: the foreground service must be running before getMediaProjection(); the service does that itself
        // right away, while this screen shows the countdown.
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        } catch (e: Exception) {
            toast(getString(R.string.err_start))
            return
        }
        runCountdown(COUNTDOWN_SECONDS.takeIf { countdownMs > 0 } ?: 0)
    }

    /** Shows 3, 2, 1 full screen, then sends the app to the background so the recording starts on the home screen. */
    private fun runCountdown(seconds: Int) {
        if (seconds <= 0) {
            moveTaskToBack(true)
            return
        }
        countingDown = true
        countdownOverlay.visibility = View.VISIBLE
        for (i in 0 until seconds) {
            handler.postDelayed({ countdownOverlay.text = (seconds - i).toString() }, i * 1000L)
        }
        handler.postDelayed({
            countdownOverlay.visibility = View.GONE
            countingDown = false
            moveTaskToBack(true)
        }, seconds * 1000L)
    }

    /** Real screen size in pixels, system bars included (what the projection captures). */
    private fun screenSize(): Pair<Int, Int> {
        if (Build.VERSION.SDK_INT >= 30) {
            val bounds = windowManager.maximumWindowMetrics.bounds
            return bounds.width() to bounds.height()
        }
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay.getRealMetrics(metrics)
        return metrics.widthPixels to metrics.heightPixels
    }

    private fun openDeveloperOptions() {
        val enabled = Settings.Global.getInt(contentResolver, Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1
        if (enabled) {
            if (!tryStart(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))) tryStart(Intent(Settings.ACTION_SETTINGS))
        } else {
            toast(getString(R.string.dev_options_off), long = true)
            if (!tryStart(Intent(Settings.ACTION_DEVICE_INFO_SETTINGS))) tryStart(Intent(Settings.ACTION_SETTINGS))
        }
    }

    private fun tryStart(intent: Intent): Boolean = try {
        startActivity(intent)
        true
    } catch (e: Exception) {
        false
    }

    private fun granted(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun toast(message: String, long: Boolean = false) {
        Toast.makeText(this, message, if (long) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
