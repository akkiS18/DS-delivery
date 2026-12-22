package com.dsdelivery.admin.ui.kit

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** The soft line icons of the approved mockup (owner 2026-12-21): 24 x 24, two units thick, round ends. Tint them like any other icon. */
object DsIcons {
    private fun icon(name: String, vararg lines: String, filled: String? = null, width: Float = 2f, w: Float = 24f, h: Float = 24f): ImageVector {
        val ink = SolidColor(Color.Black)
        return ImageVector.Builder(name, w.dp, h.dp, w, h).apply {
            filled?.let { addPath(addPathNodes(it), PathFillType.NonZero, fill = ink) }
            lines.forEach { addPath(addPathNodes(it), PathFillType.NonZero, stroke = ink, strokeLineWidth = width, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) }
        }.build()
    }

    private const val BELL = "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9z"
    private const val CLAPPER = "M13.7 21a2 2 0 0 1-3.4 0"
    private const val WALLET = "M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5"
    private const val CHAT = "M21 12a8 8 0 0 1-8 8H4l1.8-3A8 8 0 1 1 21 12z"
    private const val PHONE = "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"

    val Bell = icon("Bell", BELL, CLAPPER)
    val BellFilled = icon("BellFilled", BELL, CLAPPER, filled = BELL)
    val Wallet = icon("Wallet", WALLET, "M17 14h.01")
    val ChatBubble = icon("ChatBubble", CHAT)
    val ChatBubbleFilled = icon("ChatBubbleFilled", CHAT, filled = CHAT)
    val Menu = icon("Menu", "M4 7h16M4 12h16M4 17h16")
    val Phone = icon("Phone", PHONE)
    val Search = icon("Search", "M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20.5 20.5 16 16")
    val Back = icon("Back", "M20 12H4M10 6l-6 6 6 6")
    val Dots = icon("Dots", "M12 5h.01M12 12h.01M12 19h.01", width = 3.4f)
    val Check = icon("Check", "M20 6 9 17l-5-5")
    val Send = icon("Send", filled = "M3 20.5 21.5 12 3 3.5v6.6L15 12 3 13.9z")
    val Close = icon("Close", "M6 6l12 12M18 6 6 18")
    val Swap = icon("Swap", "M4 8h15l-4-4M20 16H5l4 4")
    val Copy = icon("Copy", "M11 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z", "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1")
    val Trash = icon("Trash", "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6")
    val Right = icon("Right", "M9 6l6 6-6 6")
    val Receipt = icon("Receipt", "M5 3v18l2.5-1.5L10 21l2-1.5 2 1.5 2.5-1.5L19 21V3zM9 8h6M9 12h6")
    val Pen = icon("Pen", "M4 20h4L20 8l-4-4L4 16zM14 6l4 4")
    val Key = icon("Key", "M4 15a4 4 0 1 0 8 0a4 4 0 1 0-8 0M11 12l9-9M16 7l3 3")
    val Lock = icon("Lock", "M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z", "M8 11V7a4 4 0 0 1 8 0v4")
    val Picture = icon("Picture", "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M7.2 10a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M4 18l5-5 4 4 3-3 4 4")
    val PaperPlane = icon("PaperPlane", "M21 4 3 11l6 2.5L11.5 20 21 4zM9 13.5 21 4")
    val Map = icon("Map", "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14")
    val Plus = icon("Plus", "M12 5v14M5 12h14")
    val Clock = icon("Clock", "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3 2")
    val Reopen = icon("Reopen", "M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4")

    /** Solid ones for the small round badges of the order's road: thin lines get lost there. */
    val PotSolid = icon("PotSolid", filled = "M10.5 4.5a1.5 1.5 0 0 1 3 0v.6c3 .5 5.2 2 5.7 3.9H4.8c.5-1.9 2.7-3.4 5.7-3.9zM2.5 11.5c0-.6.4-1 1-1h17c.6 0 1 .4 1 1s-.4 1-1 1H20V17a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4.5h-.5c-.6 0-1-.4-1-1z")
    val HomeSolid = icon("HomeSolid", filled = "M11 3.4a1.5 1.5 0 0 1 2 0l8 7.1c.7.6.3 1.7-.6 1.7H19v6.3a2 2 0 0 1-2 2h-2.5V15.5c0-.6-.4-1-1-1h-3c-.6 0-1 .4-1 1v5H7a2 2 0 0 1-2-2v-6.3H3.6c-.9 0-1.3-1.1-.6-1.7z")
    val StoreSolid = icon("StoreSolid", filled = "M5.3 4h13.4c.5 0 .9.3 1.1.7l1.7 4c.1 1.7-1.1 3-2.7 3-1 0-1.9-.5-2.4-1.3a2.8 2.8 0 0 1-4.4 0 2.8 2.8 0 0 1-4.4 0c-.5.8-1.4 1.3-2.4 1.3-1.6 0-2.8-1.3-2.7-3l1.7-4c.2-.4.6-.7 1.1-.7zM4.5 13.3c1.2.1 2.2-.2 3.1-.8a4.7 4.7 0 0 0 4.400 0 4.700 4.700 0 0 0 4.400 0c.9.6 1.9.9 3.1.8v5.2a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5z")

    /** Message states: sent, and read by the customer. */
    val Sent = icon("Sent", "M1.5 8.5 6 13 15 3", width = 2.2f, w = 18f, h = 16f)
    val Read = icon("Read", "M1.5 8.5 6 13 15 3M11 12.5 11.5 13 21 3", width = 2.2f, w = 24f, h = 16f)
}
