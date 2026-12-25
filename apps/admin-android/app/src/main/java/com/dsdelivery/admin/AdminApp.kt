package com.dsdelivery.admin

import android.app.Application
import com.dsdelivery.admin.core.AlarmPlayer
import com.dsdelivery.admin.core.ChatOutbox
import com.dsdelivery.admin.core.RESTAURANT_CHAT
import com.dsdelivery.admin.core.Notifier
import com.dsdelivery.admin.core.Watcher
import com.dsdelivery.admin.data.Repository
import com.dsdelivery.admin.data.SessionStore
import com.dsdelivery.admin.data.UiCache
import com.dsdelivery.admin.service.WatchService
import com.dsdelivery.update.AppUpdater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow

/** [kind] = the kind of the attention item or news line; [ticketId] = the conversation to open. */
data class OpenRequest(val kind: String, val ticketId: String? = null)

/** Process-wide singletons (one polling loop, one alarm). The foreground service keeps this process alive while on duty. */
class AdminApp : Application() {

    lateinit var session: SessionStore private set
    lateinit var cache: UiCache private set
    lateinit var repository: Repository private set
    lateinit var alarm: AlarmPlayer private set
    lateinit var notifier: Notifier private set
    lateinit var watcher: Watcher private set

    /** Chat messages on their way; they outlive the chat screen. */
    lateinit var outbox: ChatOutbox private set

    val updater: AppUpdater by lazy { AppUpdater.get(this, "admin") }

    /** What the tapped notification was about; the main screen goes there once it is unlocked, then clears it. */
    val openRequest = MutableStateFlow<OpenRequest?>(null)

    override fun onCreate() {
        super.onCreate()
        instance = this
        session = SessionStore(this)
        cache = UiCache()
        repository = Repository(session)
        alarm = AlarmPlayer(this)
        notifier = Notifier(this)
        val background = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        outbox = ChatOutbox(background, send = { id, key, text ->
            if (id.startsWith(RESTAURANT_CHAT)) repository.replyRestaurant(id.removePrefix(RESTAURANT_CHAT), key, text) else repository.replyTicket(id, key, text)
        }, onSignedOut = { watcher.signOutLocally() })
        watcher = Watcher(
            scope = background,
            repo = repository, session = session, alarm = alarm, notifier = notifier,
            onSignedOut = { WatchService.stop(this) },
            onClearCache = { cache.clear(); outbox.clear() },
        )
    }

    companion object {
        lateinit var instance: AdminApp private set
    }
}
