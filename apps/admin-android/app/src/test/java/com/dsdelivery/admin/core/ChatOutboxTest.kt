package com.dsdelivery.admin.core

import com.dsdelivery.admin.data.ApiResult
import com.dsdelivery.admin.data.AttentionItem
import com.dsdelivery.admin.data.ThreadMessageDto
import com.dsdelivery.admin.data.TicketActionResponse
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ChatOutboxTest {
    private val ok = ApiResult.Ok(TicketActionResponse(true, "REPLIED"))
    private fun ours(id: String, text: String) = ThreadMessageDto(id, "ADMIN", text, "2026-12-21T09:00:00.000Z")

    @Test fun `messages go out in order and a retry keeps the same key`() = runTest {
        val sent = ArrayList<Pair<String, String>>()
        var online = false
        val box = ChatOutbox(this, { _, key, text -> sent += key to text; if (online) ok else ApiResult.Offline }, {})
        box.post("t", " Salom ", emptySet())
        runCurrent()
        val failed = box.out.value.getValue("t").single()
        assertEquals(OutState.FAILED, failed.state)
        assertEquals("Salom", failed.text)
        online = true
        box.retry("t", failed.key)
        box.post("t", "Ikkinçi", emptySet())
        runCurrent()
        assertEquals(listOf("Salom", "Salom", "Ikkinçi"), sent.map { it.second })
        assertEquals(sent[0].first, sent[1].first)
        assertEquals(listOf(OutState.SENT, OutState.SENT), box.out.value.getValue("t").map { it.state })
        assertEquals(2, box.delivered.value)
    }

    @Test fun `a refused message returns to the input and is not lost`() = runTest {
        val box = ChatOutbox(this, { _, _, _ -> ApiResult.Failed(409, "NOT_YOURS", null) }, {})
        box.post("t", "Yölda", emptySet())
        runCurrent()
        assertTrue(box.out.value["t"].isNullOrEmpty())
        assertEquals("Yölda", box.drafts["t"])
        assertEquals("NOT_YOURS", box.refused.value?.why?.error)
    }

    @Test fun `the same text written twice stays until both have arrived`() {
        val out = listOf(OutMessage("a", "Ha", 0, setOf("m0")), OutMessage("b", "Ha", 0, setOf("m0")))
        val before = listOf(ours("m0", "Ha"))
        assertEquals(2, stillOut(out, before).size)
        val one = stillOut(out, before + ours("m1", "Ha"))
        assertEquals(listOf("b"), one.map { it.key })
        assertEquals("the first arrival must not settle the second one", listOf("b"), stillOut(one, before + ours("m1", "Ha")).map { it.key })
        assertTrue(stillOut(one, before + ours("m1", "Ha") + ours("m2", "Ha")).isEmpty())
    }

    @Test fun `a ticket item names its conversation`() {
        fun item(kind: String, key: String) = AttentionItem(key = key, kind = kind, severity = "MEDIUM", title = "", detail = "", restaurant = null, orderCode = null, since = null, ageSeconds = null, acked = false, snoozeUntil = null, alarm = false)
        assertEquals("abc", ticketOf(item("SUPPORT_TICKET", "SUPPORT_TICKET:abc")))
        assertNull(ticketOf(item("CARD_PENDING", "CARD_PENDING:abc")))
    }
}
