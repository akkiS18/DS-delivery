package com.dsdelivery.courier.core

import com.dsdelivery.courier.data.OfferDto

/**
 * Decides when the phone rings for a pending courier offer. Pure logic (no Android classes) so it is unit-tested.
 * An offer rings until answered, expired, or silenced for [silenceMs]. A new offer id always rings immediately.
 */
class OfferTracker(private val silenceMs: Long = DEFAULT_SILENCE_MS) {

    private var currentOfferId: String? = null
    private var silencedUntil: Long = 0L

    /** Feed the latest offer (or null). Returns true if the alarm should ring right now. */
    fun update(offer: OfferDto?, nowMs: Long): Boolean {
        if (offer == null) {
            currentOfferId = null
            silencedUntil = 0L
            return false
        }
        if (offer.id != currentOfferId) {
            currentOfferId = offer.id
            silencedUntil = 0L
        }
        return silencedUntil <= nowMs
    }

    /** Mute the current offer temporarily; it rings again if still pending when [silenceMs] expires. */
    fun silence(nowMs: Long) {
        if (currentOfferId != null) {
            silencedUntil = nowMs + silenceMs
        }
    }

    fun hasPendingOffer(): Boolean = currentOfferId != null

    companion object {
        const val DEFAULT_SILENCE_MS = 15_000L
    }
}
