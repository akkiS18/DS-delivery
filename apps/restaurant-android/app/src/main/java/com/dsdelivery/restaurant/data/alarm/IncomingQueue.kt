package com.dsdelivery.restaurant.data.alarm

/**
 * The order of the full-screen "Yangi buyurtma" page: one order at a time, the one that came first stands in front. Pure logic, unit-checked.
 *
 * An order keeps its place while it waits: a later order always goes to the end, whatever its number or creation time (a card order can be paid
 * long after it was created). So the order under the "Qabul qildim" button never changes by itself while a finger is on its way to it.
 */
object IncomingQueue {
    /** [shown] = the queue on the screen now, [waiting] = what the server says waits (oldest first), [done] = answered here a moment ago. */
    fun next(shown: List<String>, waiting: List<String>, done: Set<String>): List<String> {
        val open = waiting.filter { it !in done }
        return shown.filter { it in open } + open.filter { it !in shown }
    }
}
