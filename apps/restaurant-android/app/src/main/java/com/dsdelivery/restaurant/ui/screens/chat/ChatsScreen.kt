package com.dsdelivery.restaurant.ui.screens.chat

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.HeadsetMic
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PhoneCallback
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.dsdelivery.restaurant.data.api.dto.ChatRowDto
import com.dsdelivery.restaurant.data.chat.ChatCenter
import com.dsdelivery.restaurant.data.model.RecentRating
import com.dsdelivery.restaurant.ui.components.Avatar
import com.dsdelivery.restaurant.ui.components.CountBadge
import com.dsdelivery.restaurant.ui.components.HeaderIcon
import com.dsdelivery.restaurant.ui.components.MainHeader
import com.dsdelivery.restaurant.ui.components.PillRow
import com.dsdelivery.restaurant.ui.components.SearchBox
import com.dsdelivery.restaurant.ui.theme.BrandPrimary
import com.dsdelivery.restaurant.ui.theme.DividerLine
import com.dsdelivery.restaurant.ui.theme.Ink
import com.dsdelivery.restaurant.ui.theme.TextSecondary
import kotlinx.coroutines.delay

private val DsAvatarBg = BrandPrimary
private val ReviewAvatarBg = Color(0xFFB45309)
private val CUSTOMER_COLORS = listOf(Color(0xFF7C3AED), Color(0xFF2563EB), Color(0xFFBE185D), Color(0xFF0F766E), Color(0xFFC2410C), Color(0xFF4D7C0F))
private val PinnedBg = Color(0xFFF4F8F6)

/** The same order always gets the same colour, so a conversation is found again at a glance. */
internal fun customerColor(key: String?): Color = CUSTOMER_COLORS[Math.floorMod((key ?: "").hashCode(), CUSTOMER_COLORS.size)]

/** Which reviews this phone has already shown. The server keeps no such mark, so it lives here. */
class ReviewsSeen(context: Context, restaurant: String) {
    private val key = "at_$restaurant"
    private val prefs = context.applicationContext.getSharedPreferences("reviews_seen", Context.MODE_PRIVATE)
    var seenAt: Long by mutableStateOf(prefs.getLong(key, 0L))
        private set

    fun unread(reviews: List<RecentRating>): Int = reviews.count { it.atMillis > seenAt }
    fun markSeen(reviews: List<RecentRating>) {
        val newest = reviews.maxOfOrNull { it.atMillis } ?: return
        if (newest > seenAt) { seenAt = newest; prefs.edit().putLong(key, newest).apply() }
    }
}

private enum class ChatFilter(val title: String) { ALL("Hammasi"), DS("DS"), CUSTOMERS("Mijozlar"), REVIEWS("Sharhlar") }

/** "Chatlar": DS and the reviews on top, then every conversation. Customers are only their order number, never a name or a phone. */
@Composable
fun ChatsScreen(
    viewModel: ContactViewModel, center: ChatCenter, reviews: List<RecentRating>, unreadReviews: Int,
    onOpenChat: (chatId: String?) -> Unit, onOpenReviews: () -> Unit, modifier: Modifier = Modifier
) {
    val chats by center.chats.collectAsState()
    val phone by center.supportPhone.collectAsState()
    val state by viewModel.state.collectAsState()
    var filter by rememberSaveable { mutableStateOf(ChatFilter.ALL) }
    var query by rememberSaveable { mutableStateOf("") }
    var callSheet by rememberSaveable { mutableStateOf(false) }
    var askCall by rememberSaveable { mutableStateOf(false) }
    val general = chats.firstOrNull { !it.feedback && it.orderId == null }
    val others = chats.filter { it.id != general?.id }

    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) { owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { while (true) { center.refresh(); delay(15_000) } } }

    if (callSheet) CallSheet(phone, onAsk = { callSheet = false; askCall = true }, onDismiss = { callSheet = false })
    if (askCall) CallDialog(
        initial = remember { center.myPhone }, busy = state.busy, error = state.error,
        onSend = { viewModel.requestCall(it) { askCall = false; onOpenChat(center.chats.value.firstOrNull { c -> !c.feedback && c.orderId == null }?.id) } },
        onDismiss = { askCall = false; viewModel.clearError() }
    )

    Scaffold(
        topBar = {
            MainHeader("Chatlar") {
                HeaderIcon(Icons.Outlined.Phone, "DSga qo‘ng‘iroq") { callSheet = true }
                HeaderIcon(Icons.Outlined.Edit, "DSga yozish") { onOpenChat(general?.id) }
            }
        },
        containerColor = Color.White, modifier = modifier
    ) { inner ->
        Column(modifier = Modifier.fillMaxSize().padding(inner)) {
            SearchBox(query, { query = it }, Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
            PillRow(ChatFilter.entries, filter, { it.title }, { filter = it })
            val q = query.trim()
            fun hit(vararg texts: String?) = q.isEmpty() || texts.any { it?.contains(q, ignoreCase = true) == true }
            val shown = others.filter { c -> (filter == ChatFilter.ALL || filter == (if (c.feedback) ChatFilter.CUSTOMERS else ChatFilter.DS)) && hit(c.name, c.lastText) }
            val showDs = (filter == ChatFilter.ALL || filter == ChatFilter.DS) && hit("DS yordam", general?.lastText)
            val shownReviews = if (filter == ChatFilter.REVIEWS) reviews.filter { hit(it.note, it.reasons.joinToString(" ")) } else emptyList()
            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                if (showDs) item(key = "ds") {
                    Line(
                        icon = Icons.Default.HeadsetMic, color = DsAvatarBg, title = "DS yordam", text = general?.preview() ?: "Savolingizni yozing",
                        at = general?.lastAt?.let(::whenText).orEmpty(), unread = general?.unread ?: 0, pinned = true
                    ) { onOpenChat(general?.id) }
                }
                if (filter == ChatFilter.ALL && hit("Sharhlar")) item(key = "reviews") {
                    val last = reviews.maxByOrNull { it.atMillis }
                    Line(
                        icon = Icons.Default.Star, color = ReviewAvatarBg, title = "Sharhlar", text = last?.line() ?: "Hozircha sharh yo‘q",
                        at = last?.dayText.orEmpty(), unread = unreadReviews, pinned = true, onClick = onOpenReviews
                    )
                }
                items(shown, key = { it.id }) { c ->
                    Line(
                        icon = if (c.feedback) Icons.Default.Person else Icons.Default.HeadsetMic, color = if (c.feedback) customerColor(c.orderCode ?: c.id) else DsAvatarBg,
                        title = c.name, text = c.preview(), at = whenText(c.lastAt), unread = c.unread
                    ) { onOpenChat(c.id) }
                }
                items(shownReviews) { r -> Line(Icons.Default.Star, ReviewAvatarBg, r.starsText, r.line(), r.dayText, 0, onClick = onOpenReviews) }
                if (!showDs && shown.isEmpty() && shownReviews.isEmpty()) item(key = "none") {
                    Text(
                        if (q.isNotEmpty()) "Hech narsa topilmadi" else if (filter == ChatFilter.REVIEWS) "Hozircha sharh yo‘q" else "Hozircha suhbat yo‘q",
                        color = TextSecondary, fontSize = 16.sp, modifier = Modifier.padding(24.dp)
                    )
                }
            }
        }
    }
}

private val ChatRowDto.name: String get() = if (feedback) "Mijoz " + (orderCode?.let { "#$it" } ?: "(buyurtmasiz)") else "DS yordam" + (orderCode?.let { " #$it" } ?: "")
private fun ChatRowDto.preview(): String = (if (lastFrom == "RESTAURANT") "Siz: " else "") + lastText.orEmpty()
private val RecentRating.starsText: String get() = "★".repeat(stars) + "☆".repeat(5 - stars)
private fun RecentRating.line(): String = note ?: reasons.joinToString(", ").ifEmpty { starsText }
private val RecentRating.dayText: String get() = atIso?.let(::whenText).orEmpty()

@Composable
private fun Line(icon: ImageVector, color: Color, title: String, text: String, at: String, unread: Int, pinned: Boolean = false, onClick: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().background(if (pinned) PinnedBg else Color.White).clickable(onClick = onClick).padding(start = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Avatar(color) { Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(28.dp)) }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(modifier = Modifier.fillMaxWidth().heightIn(min = 77.dp).padding(end = 14.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(title, fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold, color = Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(text, fontSize = 15.sp, lineHeight = 20.sp, color = TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Column(modifier = Modifier.padding(start = 8.dp), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(at, fontSize = 13.sp, color = if (unread > 0) BrandPrimary else TextSecondary)
                    CountBadge(unread, color = BrandPrimary)
                }
            }
            HorizontalDivider(color = DividerLine)
        }
    }
}

/** The two ways to talk to DS by voice. The number row is there only when DS has given one. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CallSheet(phone: String?, onAsk: () -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Color.White) {
        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 24.dp).navigationBarsPadding()) {
            Text("DS bilan gaplashish", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = 8.dp))
            if (phone != null) SheetLine(Icons.Default.Phone, "Qo‘ng‘iroq qilish") { onDismiss(); context.dial(phone) }
            SheetLine(Icons.Default.PhoneCallback, "DS menga qo‘ng‘iroq qilsin", onAsk)
        }
    }
}

@Composable
private fun SheetLine(icon: ImageVector, text: String, onClick: () -> Unit) {
    Row(modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = BrandPrimary)
        Spacer(Modifier.width(16.dp))
        Text(text, fontSize = 17.sp, color = Ink)
    }
}
