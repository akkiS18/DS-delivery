package uz.ds.recorder

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.widget.Toast

/**
 * Records the screen with MediaProjection -> VirtualDisplay -> MediaRecorder (H.264 MP4, optional mic as AAC).
 *
 * Android 14 rules followed here:
 *  1. The service calls startForeground(type = mediaProjection [+ microphone]) BEFORE getMediaProjection().
 *  2. A MediaProjection.Callback is registered BEFORE createVirtualDisplay().
 *  3. Each consent result is used once, and createVirtualDisplay() is called once per projection.
 * Stopping: the notification's "To'xtatish" button, the app's button, or the system revoking the projection
 * (status-bar chip / "stop sharing" / screen lock on newer Android) - all end in [stopRecording], which saves the file.
 */
class RecorderService : Service() {

    enum class State { IDLE, ARMED, RECORDING }

    companion object {
        private const val TAG = "DSRecorder"
        const val ACTION_START = "uz.ds.recorder.START"
        const val ACTION_STOP = "uz.ds.recorder.STOP"
        const val EXTRA_RESULT_CODE = "resultCode"
        const val EXTRA_RESULT_DATA = "resultData"
        const val EXTRA_SCREEN_W = "screenW"
        const val EXTRA_SCREEN_H = "screenH"
        const val EXTRA_DPI = "dpi"
        const val EXTRA_TARGET_SHORT = "targetShort"
        const val EXTRA_MIC = "mic"
        const val EXTRA_DELAY_MS = "delayMs"

        private const val CHANNEL_ID = "recording"
        private const val NOTIFICATION_ID = 1

        @Volatile
        var state: State = State.IDLE
            private set

        /** The open screen (MainActivity) listens to refresh its button. Called on the main thread. */
        var listener: (() -> Unit)? = null

        fun stopIntent(context: Context): Intent =
            Intent(context, RecorderService::class.java).setAction(ACTION_STOP)
    }

    private val handler = Handler(Looper.getMainLooper())
    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var recorder: MediaRecorder? = null
    private var output: OutputFile? = null
    private var micOn = false

    private val projectionCallback = object : MediaProjection.Callback() {
        override fun onStop() {
            // The system or the user (status bar / "stop sharing") ended the capture.
            handler.post { stopRecording(fromSystem = true) }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> handleStart(intent)
            ACTION_STOP -> stopRecording(fromSystem = false)
            else -> if (state == State.IDLE) stopSelf()
        }
        // Never restart by itself: a new recording always needs fresh consent.
        return START_NOT_STICKY
    }

    private fun handleStart(intent: Intent) {
        if (state != State.IDLE) return
        val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(EXTRA_RESULT_DATA)
        }
        val wantMic = intent.getBooleanExtra(EXTRA_MIC, false)
        micOn = wantMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

        // Rule 1: be a foreground service of type mediaProjection before asking for the projection.
        try {
            goForeground()
        } catch (e: Exception) {
            Log.e(TAG, "startForeground failed", e)
            fail(getString(R.string.err_start))
            return
        }

        if (resultCode != Activity.RESULT_OK || data == null) {
            fail(getString(R.string.err_no_consent))
            return
        }
        val mpm = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val proj = try {
            mpm.getMediaProjection(resultCode, data)
        } catch (e: Exception) {
            Log.e(TAG, "getMediaProjection failed", e)
            null
        }
        if (proj == null) {
            fail(getString(R.string.err_start))
            return
        }
        // Rule 2: callback before createVirtualDisplay.
        proj.registerCallback(projectionCallback, handler)
        projection = proj
        setState(State.ARMED)

        val screenW = intent.getIntExtra(EXTRA_SCREEN_W, 1080)
        val screenH = intent.getIntExtra(EXTRA_SCREEN_H, 1920)
        val dpi = intent.getIntExtra(EXTRA_DPI, 420)
        val targetShort = intent.getIntExtra(EXTRA_TARGET_SHORT, 1080)
        val delayMs = intent.getLongExtra(EXTRA_DELAY_MS, 0L).coerceIn(0L, 10_000L)
        // The countdown runs on the screen meanwhile; the app then goes to the background and recording begins.
        handler.postDelayed({ beginRecording(screenW, screenH, dpi, targetShort) }, delayMs)
    }

    private fun beginRecording(screenW: Int, screenH: Int, dpi: Int, targetShort: Int) {
        val proj = projection ?: return
        if (state != State.ARMED) return

        val caps = h264Capabilities()
        val spec = VideoSizing.compute(
            screenWidth = screenW,
            screenHeight = screenH,
            targetShort = targetShort,
            encoderMaxBitRate = caps?.bitrateRange?.upper ?: Int.MAX_VALUE,
            isSupported = { w, h -> caps?.areSizeAndRateSupported(w, h, VideoSizing.FPS.toDouble()) ?: true },
        )
        Log.i(TAG, "screen ${screenW}x$screenH dpi $dpi -> video ${spec.width}x${spec.height} ${spec.bitRate} bps mic=$micOn")

        // Prepare the recorder first: if the microphone is busy, retry silently without it (the projection is still unused).
        var prepared = prepareRecorder(spec, micOn)
        if (prepared == null && micOn) {
            micOn = false
            toast(getString(R.string.mic_failed))
            prepared = prepareRecorder(spec, false)
        }
        if (prepared == null) {
            fail(getString(R.string.err_start))
            return
        }
        val (rec, out) = prepared
        recorder = rec
        output = out

        try {
            // Rule 3: one virtual display for this projection.
            virtualDisplay = proj.createVirtualDisplay(
                "DS-Recorder",
                spec.width,
                spec.height,
                dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                rec.surface,
                null,
                handler,
            )
            rec.start()
        } catch (e: Exception) {
            Log.e(TAG, "start failed", e)
            fail(getString(R.string.err_start))
            return
        }
        setState(State.RECORDING)
        // Only refresh the notification text: calling startForeground() again from the background could be refused
        // for the microphone type on Android 14 (while-in-use rule).
        try {
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, buildNotification(recording = true))
        } catch (e: Exception) {
            Log.w(TAG, "notification update failed", e)
        }
    }

    private fun prepareRecorder(spec: VideoSpec, withMic: Boolean): Pair<MediaRecorder, OutputFile>? {
        var rec: MediaRecorder? = null
        var out: OutputFile? = null
        return try {
            rec = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(this) else @Suppress("DEPRECATION") MediaRecorder()
            out = OutputFile.create(this)
            if (withMic) rec.setAudioSource(MediaRecorder.AudioSource.MIC)
            rec.setVideoSource(MediaRecorder.VideoSource.SURFACE)
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            out.attachTo(rec)
            rec.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
            rec.setVideoSize(spec.width, spec.height)
            rec.setVideoFrameRate(spec.fps)
            rec.setVideoEncodingBitRate(spec.bitRate)
            if (withMic) {
                rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                rec.setAudioEncodingBitRate(128_000)
                rec.setAudioSamplingRate(44_100)
                rec.setAudioChannels(1)
            }
            rec.setOnErrorListener { _, what, extra ->
                Log.e(TAG, "MediaRecorder error $what/$extra")
                handler.post { stopRecording(fromSystem = false) }
            }
            rec.prepare()
            rec to out
        } catch (e: Exception) {
            Log.e(TAG, "prepare failed (mic=$withMic)", e)
            try {
                rec?.release()
            } catch (_: Exception) {
            }
            out?.finish(success = false)
            null
        }
    }

    private fun stopRecording(fromSystem: Boolean) {
        if (state == State.IDLE) {
            stopSelf()
            return
        }
        val wasRecording = state == State.RECORDING
        handler.removeCallbacksAndMessages(null)

        var videoOk = false
        recorder?.let { rec ->
            if (wasRecording) {
                videoOk = try {
                    rec.stop()
                    true
                } catch (e: RuntimeException) {
                    // Thrown when nothing usable was recorded (stopped within the first moment).
                    Log.w(TAG, "stop: no usable data", e)
                    false
                }
            }
            try {
                rec.release()
            } catch (_: Exception) {
            }
        }
        recorder = null
        val saved = output?.finish(videoOk) ?: false
        val path = output?.shownPath
        output = null
        releaseProjection()

        when {
            saved -> toast(getString(R.string.saved, path), long = true)
            wasRecording -> toast(getString(R.string.err_too_short))
            fromSystem -> toast(getString(R.string.stopped))
        }
        finishService()
    }

    private fun fail(message: String) {
        handler.removeCallbacksAndMessages(null)
        try {
            recorder?.release()
        } catch (_: Exception) {
        }
        recorder = null
        output?.finish(success = false)
        output = null
        releaseProjection()
        toast(message, long = true)
        finishService()
    }

    private fun releaseProjection() {
        try {
            virtualDisplay?.release()
        } catch (_: Exception) {
        }
        virtualDisplay = null
        projection?.let {
            // Unregister first so our own stop() does not call onStop() back into stopRecording().
            try {
                it.unregisterCallback(projectionCallback)
            } catch (_: Exception) {
            }
            try {
                it.stop()
            } catch (_: Exception) {
            }
        }
        projection = null
    }

    private fun finishService() {
        setState(State.IDLE)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        // Killed while busy (e.g. from recent apps on some phones): still try to save what was recorded.
        if (state != State.IDLE) stopRecording(fromSystem = true)
        super.onDestroy()
    }

    private fun setState(newState: State) {
        state = newState
        listener?.invoke()
    }

    // ---------- notification ----------

    private fun goForeground() {
        val notification = buildNotification(recording = false)
        if (Build.VERSION.SDK_INT >= 29) {
            var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            if (micOn && Build.VERSION.SDK_INT >= 30) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            startForeground(NOTIFICATION_ID, notification, type)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(recording: Boolean): Notification {
        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(CHANNEL_ID, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW)
                channel.setShowBadge(false)
                nm.createNotificationChannel(channel)
            }
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val stopPi = PendingIntent.getService(this, 1, stopIntent(this), piFlags)
        val openPi = PendingIntent.getActivity(
            this, 2,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            piFlags,
        )
        val stopAction = Notification.Action.Builder(
            Icon.createWithResource(this, R.drawable.ic_stop),
            getString(R.string.stop),
            stopPi,
        ).build()

        builder
            .setSmallIcon(R.drawable.ic_stat_rec)
            .setContentTitle(getString(if (recording) R.string.notif_recording else R.string.notif_preparing))
            .setContentText(getString(R.string.notif_text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPi)
            .addAction(stopAction)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (recording) {
            builder.setUsesChronometer(true).setWhen(System.currentTimeMillis()).setShowWhen(true)
        }
        if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return builder.build()
    }

    // ---------- helpers ----------

    /** Capabilities of the phone's default H.264 encoder (MediaRecorder uses the first one listed). */
    private fun h264Capabilities(): MediaCodecInfo.VideoCapabilities? = try {
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
            .firstOrNull { info -> info.isEncoder && info.supportedTypes.any { it.equals("video/avc", ignoreCase = true) } }
            ?.getCapabilitiesForType("video/avc")
            ?.videoCapabilities
    } catch (e: Exception) {
        null
    }

    private fun toast(message: String, long: Boolean = false) {
        Toast.makeText(applicationContext, message, if (long) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
    }
}
