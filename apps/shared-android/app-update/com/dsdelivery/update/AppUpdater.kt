package com.dsdelivery.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.core.content.pm.PackageInfoCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * A staff app (they are not on Google Play) finds its newer version on the download site and installs it over itself.
 * Trust: the list and the file come over HTTPS from our own site, the file must have the listed SHA-256, our package name and the listed version code,
 * and Android itself refuses an update that is not signed with the key of the installed app.
 */
class AppUpdater private constructor(private val context: Context, private val app: String, private val busy: () -> Boolean) {
    private val _state = MutableStateFlow<UpdateState>(UpdateState.None)
    val state: StateFlow<UpdateState> = _state.asStateFlow()

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Mutex()
    private val http = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()
    private val dir = File(context.cacheDir, "update")
    private var checkedAt = 0L
    @Volatile private var confirmIntent: Intent? = null

    private val installedCode: Long get() = PackageInfoCompat.getLongVersionCode(context.packageManager.getPackageInfo(context.packageName, 0))

    /** Cheap to call often: asks the site at most every half hour. */
    fun check() {
        if (context.packageName.endsWith(".debug")) return // a test build has another package name
        if (checkedAt != 0L && SystemClock.elapsedRealtime() - checkedAt < CHECK_EVERY_MS) return
        scope.launch {
            if (!lock.tryLock()) return@launch
            try {
                val found = fetch() ?: return@launch
                checkedAt = SystemClock.elapsedRealtime()
                val offer = UpdateRules.offer(installedCode, found)
                if (offer == null) dir.deleteRecursively()
                _state.value = if (offer == null) UpdateState.None else UpdateState.Available(offer)
            } catch (e: IOException) {
                // No internet: the next look finds it.
            } finally { lock.unlock() }
        }
    }

    /** Back from the settings with the permission given: go on without another tap. */
    fun onResume() {
        if (_state.value is UpdateState.NeedsPermission && mayInstall()) start() else check()
    }

    /** The one button of the strip, in every state that shows it. */
    fun start() {
        val shown = when (val s = _state.value) {
            is UpdateState.Available -> s.release
            is UpdateState.NeedsPermission -> s.release
            is UpdateState.Failed -> s.release
            is UpdateState.Confirm -> { openConfirm(s.release); return }
            else -> return
        }
        if (!mayInstall()) {
            _state.value = UpdateState.NeedsPermission(shown)
            val screen = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(screen) }
            return
        }
        scope.launch {
            if (!lock.tryLock()) return@launch
            var release = shown
            try {
                _state.value = UpdateState.Downloading(release, 0)
                // A newer one may have been published since the strip appeared; the old file is gone then.
                release = UpdateRules.offer(installedCode, fetch()) ?: throw Stop(UpdateState.Why.NETWORK)
                val file = download(release)
                // An order came in while it was downloading: the file waits on the phone, the app is not closed under the person's hands.
                if (busy()) { _state.value = UpdateState.Available(release); return@launch }
                _state.value = UpdateState.Installing(release)
                install(release, file)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Stop) {
                _state.value = UpdateState.Failed(release, e.why)
            } catch (e: IOException) {
                _state.value = UpdateState.Failed(release, if (dir.usableSpace < release.size) UpdateState.Why.NO_SPACE else UpdateState.Why.NETWORK)
            } catch (e: Exception) {
                _state.value = UpdateState.Failed(release, UpdateState.Why.INSTALL)
            } finally { lock.unlock() }
        }
    }

    private fun mayInstall(): Boolean = context.packageManager.canRequestPackageInstalls()

    private fun fetch(): Release? = http.newCall(Request.Builder().url("$SITE/latest.json").build()).execute().use { r ->
        if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
        UpdateRules.parse(r.body?.string().orEmpty(), app)
    }

    private fun download(release: Release): File {
        dir.mkdirs()
        val file = File(dir, "${release.versionCode}-${release.sha256.take(12)}.apk")
        dir.listFiles()?.filter { it.name != file.name }?.forEach { it.delete() }
        if (file.length() == release.size && sha256(file) == release.sha256) return file // downloaded before, the install window was closed
        if (dir.usableSpace < release.size * 2 + SPARE_BYTES) throw Stop(UpdateState.Why.NO_SPACE) // the installer makes a copy of its own
        val digest = MessageDigest.getInstance("SHA-256")
        val part = File(dir, "download.part")
        http.newCall(Request.Builder().url("$SITE/$app.apk").build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
            val body = r.body ?: throw IOException("empty")
            var done = 0L
            var shown = 0
            part.outputStream().use { out ->
                body.byteStream().use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        done += n
                        if (done > release.size) throw Stop(UpdateState.Why.BAD_FILE)
                        out.write(buffer, 0, n)
                        digest.update(buffer, 0, n)
                        val percent = UpdateRules.percent(done, release.size)
                        if (percent != shown) { shown = percent; _state.value = UpdateState.Downloading(release, percent) }
                    }
                }
            }
        }
        if (digest.digest().hex() != release.sha256) { part.delete(); throw Stop(UpdateState.Why.BAD_FILE) }
        if (!part.renameTo(file)) throw IOException("rename")
        return file
    }

    @Suppress("DEPRECATION")
    private fun install(release: Release, file: File) {
        val info = context.packageManager.getPackageArchiveInfo(file.path, 0)
        if (info == null || info.packageName != context.packageName || PackageInfoCompat.getLongVersionCode(info) != release.versionCode.toLong()) {
            file.delete()
            throw Stop(UpdateState.Why.BAD_FILE)
        }
        val installer = context.packageManager.packageInstaller
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } } // left over from a closed window
        confirmIntent = null
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(file.length())
            // Android 12+: an app may update itself without the "Install?" window. Where the phone does not allow it, the window simply appears.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { session ->
                session.openWrite("base.apk", 0, file.length()).use { out ->
                    file.inputStream().use { it.copyTo(out) }
                    session.fsync(out)
                }
                // Mutable: the system adds the result to it. Explicit, and the receiver is not exported.
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                session.commit(PendingIntent.getBroadcast(context, id, Intent(context, UpdateResultReceiver::class.java), flags).intentSender)
            }
        } catch (e: Exception) {
            runCatching { installer.abandonSession(id) }
            throw e
        }
    }

    @Suppress("DEPRECATION")
    internal fun onResult(result: Intent) {
        val release = when (val s = _state.value) {
            is UpdateState.Installing -> s.release
            is UpdateState.Confirm -> s.release
            else -> return
        }
        when (result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                confirmIntent = result.getParcelableExtra(Intent.EXTRA_INTENT)
                _state.value = UpdateState.Confirm(release)
                openConfirm(release)
            }
            PackageInstaller.STATUS_SUCCESS -> _state.value = UpdateState.None // normally the app is already closed by the system
            PackageInstaller.STATUS_FAILURE_ABORTED -> _state.value = UpdateState.Available(release) // the person said no
            PackageInstaller.STATUS_FAILURE_STORAGE -> _state.value = UpdateState.Failed(release, UpdateState.Why.NO_SPACE)
            else -> _state.value = UpdateState.Failed(release, UpdateState.Why.INSTALL)
        }
    }

    private fun openConfirm(release: Release) {
        val window = confirmIntent
        if (window == null || runCatching { context.startActivity(Intent(window).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isFailure) _state.value = UpdateState.Failed(release, UpdateState.Why.INSTALL)
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) }
        }
        return digest.digest().hex()
    }

    private fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }

    private class Stop(val why: UpdateState.Why) : Exception()

    companion object {
        private const val SITE = "https://apk.sultonxoja.uz"
        const val CHECK_EVERY_MS = 30 * 60_000L
        private const val SPARE_BYTES = 20L * 1024 * 1024

        @Volatile internal var instance: AppUpdater? = null
            private set

        /** [app] = the name on the download site (deploy/apk/publish.sh); [busy] = the app must not be closed right now. */
        fun get(context: Context, app: String, busy: () -> Boolean = { false }): AppUpdater =
            instance ?: synchronized(this) { instance ?: AppUpdater(context.applicationContext, app, busy).also { instance = it } }
    }
}

/** The system's answer about the installation (declared in each app's manifest, not exported). */
class UpdateResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) { AppUpdater.instance?.onResult(intent) }
}

/** What to show now, null = nothing; looks for a new version while the screen is open. */
@Composable
fun rememberUpdateUi(updater: AppUpdater, texts: UpdateTexts, hold: Boolean): UpdateUi? {
    val state by updater.state.collectAsState()
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner, updater) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            updater.onResume()
            while (true) { delay(AppUpdater.CHECK_EVERY_MS); updater.check() }
        }
    }
    return updateUi(state, texts, hold)
}
