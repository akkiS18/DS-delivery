package com.dsdelivery.admin.core

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import com.dsdelivery.admin.R
import com.dsdelivery.admin.data.AttentionItem
import com.dsdelivery.admin.data.NewsItem
import com.dsdelivery.admin.service.SilenceReceiver
import com.dsdelivery.admin.ui.MainActivity
import com.dsdelivery.admin.ui.Palette
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap

/** The conversation an attention item is about ("SUPPORT_TICKET:<id>"), or null. */
fun ticketOf(item: AttentionItem): String? = if (item.kind == "SUPPORT_TICKET") item.key.substringAfter(':', "").ifEmpty { null } else null

/**
 * Status-bar notifications. Owner decision 2026-12-12: every message drops down from the top WITH sound (it used to be a quiet line in the shade, and
 * orders and tickets were missed). The alarm's own sound comes from [AlarmPlayer], so only that channel is silent. In quiet hours messages stay silent.
 */
class Notifier(private val context: Context) {

    private val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    private var alertKeys: Set<String> = emptySet()

    /** The unlocked app is in front of the administrator: a message drops down and leaves by itself, nothing piles up in the shade. */
    @Volatile var onScreen = false
    /** The conversation on screen: its messages need no notification. */
    @Volatile var openTicket: String? = null

    /** What has arrived in a conversation since the shade was last cleared: one notification per customer, like in a messenger. */
    private val unread = ConcurrentHashMap<String, List<NewsItem>>()

    private val logo: Bitmap? by lazy {
        runCatching { Bitmap.createScaledBitmap(BitmapFactory.decodeResource(context.resources, R.drawable.ic_admin_logo_royal), 192, 192, true) }.getOrNull()
    }

    init {
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL_DUTY, "Navbatçilik", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Ilova oçiq turganini körsatadi"
                setShowBadge(false)
            })
            // The importance of an existing channel cannot be raised by the app, so the pop-up ones have new ids and the old quiet one is removed.
            manager.deleteNotificationChannel(OLD_CHANNEL_NOTICE)
            popup(CHANNEL_ORDERS, "Buyurtmalar", "Yangi buyurtma tuşdi yoki buyurtma bekor böldi")
            popup(CHANNEL_SUPPORT, "Murojaatlar", "Yangi murojaat va mijoz yozgan xabar")
            popup(CHANNEL_NOTICE, "Pul va boşqa xabarlar", "Şubhali pul, qaytariş, kartalar, kutib qolgan işlar")
            manager.createNotificationChannel(NotificationChannel(CHANNEL_NOTICE_QUIET, "Xabarlar (jim soatlarda)", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Jim soatlarda xabarlar ovozsiz keladi"
            })
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ALERT, "Diqqat talab qiladigan holatlar", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Osilib qolgan buyurtmalar va pul muammolari"
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            })
        }
    }

    private fun popup(id: String, name: String, about: String) {
        if (Build.VERSION.SDK_INT < 26) return
        manager.createNotificationChannel(NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
            description = about // the default sound of the phone's notifications
            enableVibration(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        })
    }

    /** [kind] = what the notification is about: tapping it opens the screen where that is dealt with. */
    private fun openApp(kind: String? = null, ticketId: String? = null): PendingIntent = PendingIntent.getActivity(
        context, (ticketId ?: kind)?.hashCode() ?: 0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA_OPEN, kind).putExtra(EXTRA_TICKET, ticketId),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    /** The permanent notification of the background service. */
    fun duty(text: String): Notification = NotificationCompat.Builder(context, CHANNEL_DUTY)
        .setSmallIcon(R.drawable.ic_stat_admin)
        .setColor(BRAND)
        .setContentTitle("DS Admin — kuzatuv")
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setContentIntent(openApp())
        .build()

    fun updateDuty(text: String) {
        if (canPost()) manager.notify(ID_DUTY, duty(text))
    }

    /** Shown while items may ring (ringing or silenced for a moment). [ringing] adds the silence button. */
    fun alert(waiting: List<AttentionItem>, ringing: Boolean) {
        val keys = waiting.map { it.key }.toSet()
        val fresh = keys.any { it !in alertKeys } // a NEW problem drops down again; the same one only updates its line
        alertKeys = keys
        if (waiting.isEmpty()) { manager.cancel(ID_ALERT); return }
        if (!canPost()) return
        val first = waiting.first()
        val title = if (waiting.size == 1) first.title else "${waiting.size} ta holat diqqat talab qiladi"
        val body = if (waiting.size == 1) listOfNotNull(first.restaurant?.name, first.detail).joinToString(" · ") else waiting.joinToString("\n") { "• ${it.title}" }
        val silence = PendingIntent.getBroadcast(
            context, 1, Intent(context, SilenceReceiver::class.java).setAction(SilenceReceiver.ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val b = NotificationCompat.Builder(context, CHANNEL_ALERT)
            .setSmallIcon(R.drawable.ic_stat_admin)
            .setColor(BRAND)
            .setLargeIcon(logo)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(!fresh)
            .setContentIntent(openApp())
            .setFullScreenIntent(openApp(), true)
        if (ringing) b.addAction(0, "Ovozni öçiriş", silence)
        manager.notify(ID_ALERT, b.build())
    }

    /**
     * One pop-up with sound for each item that does not ring. [quiet] (quiet hours) delivers them without sound. A burst of more than
     * [MAX_SINGLE] new ones (for example the first look after a long time) is folded into one summary so the phone is not flooded.
     */
    fun notices(fresh: List<AttentionItem>, gone: Set<String>, quiet: Boolean, openCount: Int) {
        gone.forEach { manager.cancel(noticeId(it)) }
        if (openCount == 0) manager.cancel(ID_NOTICE_SUMMARY)
        if (fresh.isEmpty() || !canPost()) return
        if (fresh.size > MAX_SINGLE) {
            val body = fresh.joinToString("\n") { "• ${it.title}" }
            manager.notify(ID_NOTICE_SUMMARY, base(if (quiet) CHANNEL_NOTICE_QUIET else CHANNEL_NOTICE, "${fresh.size} ta yangi xabar", body, null).build())
            return
        }
        fresh.forEach {
            manager.notify(noticeId(it.key), base(if (quiet) CHANNEL_NOTICE_QUIET else channelOf(it.kind), it.title, listOfNotNull(it.restaurant?.name, it.detail).joinToString(" · "), it.kind, ticketOf(it)).build())
        }
    }

    /** New orders and customers' messages. They stay in the shade until the app is opened (see [clearMessages]), tapped or swiped away. */
    fun news(fresh: List<NewsItem>, quiet: Boolean) {
        if (fresh.isEmpty() || !canPost()) return
        val (chats, others) = fresh.partition { conversationOf(it) != null }
        chats.groupBy { conversationOf(it)!! }.forEach { (ticketId, lines) -> conversation(ticketId, lines, quiet) }
        others.groupBy { channelOf(it.kind) }.forEach { (channel, lines) ->
            val target = if (quiet) CHANNEL_NOTICE_QUIET else channel
            if (lines.size > MAX_SINGLE) {
                val title = if (channel == CHANNEL_SUPPORT) "${lines.size} ta yangi murojaat xabari" else "${lines.size} ta buyurtma xabari"
                manager.notify(if (channel == CHANNEL_SUPPORT) ID_NEWS_SUPPORT else ID_NEWS_ORDERS, base(target, title, lines.joinToString("\n") { "• ${it.title}: ${it.detail}" }, lines.last().kind).build())
            } else lines.forEach { manager.notify(noticeId(it.key), base(target, it.title, it.detail, it.kind).build()) }
        }
    }

    /** Everything a customer has written since the shade was cleared, in one notification under the customer's name; a tap opens that conversation. */
    private fun conversation(ticketId: String, lines: List<NewsItem>, quiet: Boolean) {
        if (onScreen && openTicket == ticketId) return
        val all = (unread[ticketId].orEmpty() + lines).distinctBy { it.key }.sortedBy { it.at }.takeLast(MAX_LINES)
        unread[ticketId] = all
        val last = all.last()
        val customer = Person.Builder().setName(last.customerName?.ifBlank { null } ?: "Mijoz").setKey(ticketId).build()
        val style = NotificationCompat.MessagingStyle(Person.Builder().setName("DS Admin").build())
        all.forEach { style.addMessage(it.detail, runCatching { Instant.parse(it.at).toEpochMilli() }.getOrDefault(0L), customer) }
        manager.notify(
            TAG_CHAT, noticeId(ticketId),
            base(if (quiet) CHANNEL_NOTICE_QUIET else CHANNEL_SUPPORT, last.customerName ?: "Mijoz", last.detail, last.kind, ticketId).setStyle(style).build(),
        )
    }

    /**
     * The administrator has opened the app: everything it has to say is on its screens now, so the shade is emptied (owner 2026-12-21).
     * Two stay: the line of the background service, which Android requires, and an urgent problem nobody has solved yet.
     */
    fun clearMessages() {
        unread.clear()
        runCatching { manager.activeNotifications.filter { it.id != ID_DUTY && it.id != ID_ALERT }.forEach { manager.cancel(it.tag, it.id) } }
    }

    /** The conversation was opened: its notification goes even when the app was opened some other way. */
    fun clearConversation(ticketId: String) {
        unread.remove(ticketId)
        manager.cancel(TAG_CHAT, noticeId(ticketId))
    }

    /** "Namuna yuboriş" in Sozlamalar: exactly what a new order looks and sounds like. */
    fun sample() {
        if (canPost()) manager.notify(ID_SAMPLE, base(CHANNEL_ORDERS, "Namuna: yangi buyurtma", "Xabarlar şunday tepadan tuşadi va ovoz beradi.", null).build())
    }

    /** False when the phone (or the owner, in its settings) keeps one of the message channels from dropping down or muted it. */
    fun popupsAllowed(): Boolean = Build.VERSION.SDK_INT < 26 || listOf(CHANNEL_ORDERS, CHANNEL_SUPPORT, CHANNEL_NOTICE).all {
        val c = manager.getNotificationChannel(it) ?: return@all true
        c.importance >= NotificationManager.IMPORTANCE_HIGH && c.sound != null
    }

    private fun conversationOf(n: NewsItem): String? = n.ticketId ?: n.chatId?.let { RESTAURANT_CHAT + it }

    private fun channelOf(kind: String): String = when (kind) {
        "NEW_ORDER", "ORDER_CLOSED" -> CHANNEL_ORDERS
        "TICKET_NEW", "TICKET_MESSAGE", "SUPPORT_TICKET", "RESTAURANT_MESSAGE", "RESTAURANT_CALL" -> CHANNEL_SUPPORT
        else -> CHANNEL_NOTICE
    }

    private fun base(channel: String, title: String, body: String, kind: String?, ticketId: String? = null): NotificationCompat.Builder = NotificationCompat.Builder(context, channel)
        .setSmallIcon(R.drawable.ic_stat_admin)
        .setColor(BRAND)
        .setLargeIcon(logo)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setPriority(if (channel == CHANNEL_NOTICE_QUIET) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
        .setDefaults(if (channel == CHANNEL_NOTICE_QUIET) 0 else NotificationCompat.DEFAULT_ALL) // only read before Android 8
        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setAutoCancel(true)
        .setContentIntent(openApp(kind, ticketId))
        .setTimeoutAfter(if (onScreen) ON_SCREEN_MS else 0)

    private fun noticeId(key: String): Int = ID_NOTICE_BASE + (key.hashCode() and 0xFFFF)

    fun canPost(): Boolean =
        (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            manager.areNotificationsEnabled()

    fun canFullScreen(): Boolean = Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent()

    companion object {
        const val CHANNEL_DUTY = "duty"
        const val CHANNEL_ALERT = "alert"
        const val CHANNEL_NOTICE = "notice_popup"
        const val CHANNEL_ORDERS = "orders_popup"
        const val CHANNEL_SUPPORT = "support_popup"
        private const val OLD_CHANNEL_NOTICE = "notice"
        const val EXTRA_OPEN = "com.dsdelivery.admin.OPEN"
        const val EXTRA_TICKET = "com.dsdelivery.admin.TICKET"
        private const val TAG_CHAT = "chat"
        private const val MAX_LINES = 8
        private const val ON_SCREEN_MS = 6_000L
        private val BRAND = Palette.Light.primary.toInt()
        const val CHANNEL_NOTICE_QUIET = "notice_quiet"
        const val MAX_SINGLE = 3
        const val ID_NOTICE_SUMMARY = 2003
        const val ID_NEWS_ORDERS = 2004
        const val ID_NEWS_SUPPORT = 2005
        const val ID_SAMPLE = 2006
        const val ID_NOTICE_BASE = 3000
        const val ID_DUTY = 2001
        const val ID_ALERT = 2002
    }
}
