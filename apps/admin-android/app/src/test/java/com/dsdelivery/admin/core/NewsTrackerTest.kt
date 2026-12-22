package com.dsdelivery.admin.core

import com.dsdelivery.admin.data.NewsItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NewsTrackerTest {
    private fun line(key: String) = NewsItem(key, "NEW_ORDER", "t", "d", null, "2026-12-12T10:00:00.000Z")
    private var saved: Set<String>? = null
    private fun tracker(seen: Set<String>?) = NewsTracker(seen) { saved = it }

    @Test fun `the first look announces nothing, later lines are announced once`() {
        val t = tracker(null)
        assertTrue(t.update(listOf(line("a")), true).isEmpty())
        assertEquals(listOf("b"), t.update(listOf(line("a"), line("b")), true).map { it.key })
        assertTrue(t.update(listOf(line("a"), line("b")), true).isEmpty())
        assertEquals(setOf("a", "b"), saved)
    }

    @Test fun `a phone that was first asked when nothing had happened announces the next line`() {
        val t = tracker(null)
        t.update(emptyList(), true)
        assertEquals(emptySet<String>(), saved)
        assertEquals(listOf("a"), t.update(listOf(line("a")), true).map { it.key })
    }

    @Test fun `a restart does not repeat what was shown and does not lose what was missed`() {
        val t = tracker(setOf("a"))
        assertEquals(listOf("b"), t.update(listOf(line("a"), line("b")), true).map { it.key })
    }

    @Test fun `off duty lines are not announced and do not come back on duty`() {
        val t = tracker(setOf("a"))
        assertTrue(t.update(listOf(line("a"), line("b")), false).isEmpty())
        assertTrue(t.update(listOf(line("a"), line("b")), true).isEmpty())
    }

    @Test fun `only the keys of the current answer are kept`() {
        val t = tracker(setOf("old"))
        t.update(listOf(line("a")), true)
        assertEquals(setOf("a"), saved)
    }
}
