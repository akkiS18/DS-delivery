package com.dsdelivery.restaurant.data.net

/**
 * Decides when "the internet came back or changed" must be acted on. Pure logic (no Android classes), so it is unit-checked.
 * Android reports the default network many times (each signal change); only three moments matter: the first network after none, another network
 * (Wi-Fi to mobile data), and the same network whose internet started to work (a router that was on but had no internet).
 */
class ReconnectDetector {
    private var current: Long? = null
    private var validated = false
    private var started = false

    val online: Boolean get() = current != null

    /** The default network is now [id]. @return true = drop the old connections and ask the server at once. */
    @Synchronized
    fun onAvailable(id: Long): Boolean {
        val changed = current != id
        val first = !started
        started = true
        current = id
        if (changed) validated = false
        return changed && !first
    }

    /** Android checked whether the internet really works on [id]. @return true only when it has just started to work. */
    @Synchronized
    fun onValidated(id: Long, works: Boolean): Boolean {
        if (current != id) return false
        val began = works && !validated
        validated = works
        return began
    }

    /** No network at all. */
    @Synchronized
    fun onLost(id: Long) {
        started = true
        if (current == id) { current = null; validated = false }
    }
}
