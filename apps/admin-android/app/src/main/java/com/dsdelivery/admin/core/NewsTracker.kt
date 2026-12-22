package com.dsdelivery.admin.core

import com.dsdelivery.admin.data.NewsItem

/**
 * News (a new order, a new ticket, a customer's reply) is shown ONCE per phone, also across restarts: [seen] is what this phone has already shown,
 * null = it has never looked (nothing is announced then, the past half hour is not new to somebody who has just signed in).
 * The server sends only the last half hour, so only the keys of the current answer need to be remembered. Pure logic, unit-tested.
 */
class NewsTracker(private var seen: Set<String>?, private val remember: (Set<String>) -> Unit) {

    /** [announce] false = off duty: the lines are marked as seen without a notification. */
    fun update(news: List<NewsItem>, announce: Boolean): List<NewsItem> {
        val before = seen
        val keys = news.mapTo(LinkedHashSet()) { it.key }
        if (keys != before) { seen = keys; remember(keys) }
        if (before == null || !announce) return emptyList()
        return news.filter { it.key !in before }
    }

    /** Signed out: the next administrator starts afresh. */
    fun reset() { seen = null }
}
