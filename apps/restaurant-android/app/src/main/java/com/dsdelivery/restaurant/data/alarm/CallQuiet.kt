package com.dsdelivery.restaurant.data.alarm

/**
 * What the bell does while the person holding this phone is talking (owner request 2026-12-22: "it must not ring while I am on a call").
 * Pure logic (no Android classes), so it is unit-checked.
 *
 * During a call the waiting orders are HELD: no ringtone, one short buzz per new order, the notification stays. When the call ends they ring at once.
 * An order is held for [maxQuietMs] at most: on older phones a calling app can leave the "in a call" state switched on after hanging up, and
 * without a limit the kitchen would never hear an order again.
 */
class CallQuiet(private val maxQuietMs: Long = MAX_QUIET_MS) {

    /** [ring]: play the bell. [held]: orders wait silently because of the call. [buzz]: vibrate once now. */
    data class Decision(val ring: Boolean, val held: Boolean, val buzz: Boolean)

    private val heldSince = HashMap<String, Long>()
    private var known: Set<String> = emptySet()

    /** [due]: the orders that would ring right now if there were no call. Safe to call again and again with the same input. */
    fun decide(due: Set<String>, inCall: Boolean, now: Long): Decision {
        val fresh = due - known
        known = due.toSet()
        if (!inCall) {
            heldSince.clear()
            return Decision(ring = due.isNotEmpty(), held = false, buzz = false)
        }
        heldSince.keys.retainAll(due)
        due.forEach { if (it !in heldSince) heldSince[it] = now }
        val tooLong = heldSince.values.any { now - it >= maxQuietMs }
        return Decision(ring = tooLong, held = due.isNotEmpty() && !tooLong, buzz = fresh.isNotEmpty() && !tooLong)
    }

    companion object {
        const val MAX_QUIET_MS = 10 * 60_000L
    }
}
