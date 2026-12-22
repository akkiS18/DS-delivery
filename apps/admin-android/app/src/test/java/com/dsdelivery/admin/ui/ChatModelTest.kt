package com.dsdelivery.admin.ui

import com.dsdelivery.admin.core.OutMessage
import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.ThreadMessageDto
import com.dsdelivery.admin.data.TicketHistoryResponse
import com.dsdelivery.admin.data.TicketRowDto
import com.dsdelivery.admin.ui.kit.DsIcons
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ChatModelTest {
    private val zone = ZoneId.of("Asia/Tashkent")
    private val today = LocalDate.of(2026, 12, 21)
    private fun msg(id: String, from: String, at: String, by: String? = null) = ThreadMessageDto(id, from, "x$id", at, by)
    private fun row(id: String, mine: Boolean = false, status: String = "RESOLVED", code: String = "K7M2P", owner: String? = null) =
        TicketRowDto(id, 7, status, owner, mine, code, "Muslima", "Dilnoza", "2026-12-20T10:00:00.000Z", "2026-12-20T10:00:00.000Z", "CUSTOMER", "Rahmat")

    @Test fun `days separate the messages, midnight is Tashkent's`() {
        val rows = chatRows(
            listOf(msg("1", "CUSTOMER", "2026-12-17T13:20:00.000Z"), msg("2", "ADMIN", "2026-12-20T19:30:00.000Z"), msg("3", "ADMIN", "2026-12-21T04:00:00.000Z")),
            emptyList(), emptyList(), null, today, zone,
        )
        assertEquals(listOf("day-17.12", "1", "day-Bugun", "2", "3"), rows.map { it.key })
    }

    @Test fun `read ticks only on our messages the customer has opened, the other administrator is named`() {
        val rows = chatRows(
            listOf(msg("1", "ADMIN", "2026-12-21T04:00:00.000Z", "Dilmurod"), msg("2", "CUSTOMER", "2026-12-21T04:01:00.000Z"), msg("3", "ADMIN", "2026-12-21T04:10:00.000Z", "Sulton")),
            emptyList(), listOf("Dilmurod"), "2026-12-21T04:05:00.000Z", today, zone,
        ).filterIsInstance<ChatRow.Bubble>()
        assertEquals(listOf(true, false, false), rows.map { it.seen })
        assertEquals(listOf("Dilmurod", null, null), rows.map { it.by })
    }

    @Test fun `a message on its way stands last, on today`() {
        val out = OutMessage("k", "Yölda", java.time.Instant.parse("2026-12-21T05:00:00.000Z").toEpochMilli(), setOf("1"))
        val rows = chatRows(listOf(msg("1", "CUSTOMER", "2026-12-20T05:00:00.000Z")), listOf(out), emptyList(), null, today, zone)
        assertEquals(listOf("day-Keça", "1", "day-Bugun", "out-k"), rows.map { it.key })
    }

    @Test fun `a phone clock that is behind never makes two rows with one key`() {
        val out = OutMessage("k", "Yölda", java.time.Instant.parse("2026-12-20T18:00:00.000Z").toEpochMilli(), setOf("1", "2"))
        val keys = chatRows(listOf(msg("1", "CUSTOMER", "2026-12-20T05:00:00.000Z"), msg("2", "CUSTOMER", "2026-12-21T05:00:00.000Z")), listOf(out), emptyList(), null, today, zone).map { it.key }
        assertEquals(keys.distinct(), keys)
        assertEquals("out-k", keys.last())
    }

    @Test fun `texts of a row and of the header`() {
        assertEquals("Muslima · #K7M2P", aboutLine(row("a")))
        assertEquals("Umumiy savol · yangi", aboutLine(row("a", status = "OPEN", code = NO_ORDER)))
        assertEquals("Muslima · #K7M2P · Dilmurod", aboutLine(row("a", status = "IN_PROGRESS", owner = "Dilmurod")))
        assertEquals("Muslima · #K7M2P", aboutLine(row("a", status = "IN_PROGRESS", owner = "Sulton", mine = true)))
        assertEquals("4-buyurtmasi · ilovadan", chatSubtitle(true, 3, true))
        assertEquals("hali buyurtma olmagan · Telegram", chatSubtitle(false, 0, false))
        assertTrue(matchesTicket(row("a"), "#k7m2p"))
        assertFalse(matchesTicket(row("a"), "turon"))
    }

    @Test fun `history loads ten by ten, never the same page twice, and stops at the end`() = runTest {
        val asked = ArrayList<String?>()
        val gate = CompletableDeferred<Unit>()
        val h = TicketHistory { cursor, _ ->
            asked += cursor
            if (cursor == "c1") gate.await()
            ApiResult.Ok(if (cursor == null) TicketHistoryResponse(listOf(row("1"), row("2")), "c1") else TicketHistoryResponse(listOf(row("2"), row("3")), null))
        }
        h.start("")
        val a = launch { h.more() }
        runCurrent()
        assertTrue(h.loading)
        h.more()
        gate.complete(Unit)
        a.join()
        h.more()
        assertEquals(listOf(null, "c1"), asked)
        assertEquals(listOf("1", "2", "3"), h.rows?.map { it.id })
        assertTrue(h.ended)
        h.start("")
        assertEquals("nothing changed: the list keeps its place", 3, h.rows?.size)
    }

    @Test fun `an answer to an older search is thrown away`() = runTest {
        val slow = CompletableDeferred<Unit>()
        val h = TicketHistory { _, q -> if (q == "os") slow.await(); ApiResult.Ok(TicketHistoryResponse(listOf(row(q)), null)) }
        val first = launch { h.start("os") }
        runCurrent()
        h.start("osh")
        slow.complete(Unit)
        first.join()
        assertEquals(listOf("osh"), h.rows?.map { it.id })
        assertFalse(h.loading)
    }

    /** The paths are parsed when an icon is first used: a typo would crash the screen. */
    @Test fun `every icon can be drawn`() {
        val icons = DsIcons::class.java.methods.filter { it.name.startsWith("get") && it.parameterCount == 0 && it.returnType.simpleName == "ImageVector" }
        assertTrue(icons.size >= 25)
        icons.forEach { it.invoke(DsIcons) }
    }
}
