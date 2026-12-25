package com.dsdelivery.restaurant.unitchecks

import com.dsdelivery.restaurant.data.alarm.IncomingQueue
import kotlin.system.exitProcess

private var failures = 0
private fun check(name: String, actual: Any?, expected: Any?) {
    if (actual == expected) println("  ok   $name") else { failures++; println("  FAIL $name: expected $expected, actual $actual") }
}

fun main() {
    println("The full-screen page of new orders")
    val none = emptySet<String>()
    check("three at once: the oldest first", IncomingQueue.next(emptyList(), listOf("A", "B", "C"), none), listOf("A", "B", "C"))
    check("a later payment of an older order goes to the end", IncomingQueue.next(listOf("B"), listOf("A", "B"), none), listOf("B", "A"))
    check("accepted: the next one comes", IncomingQueue.next(listOf("A", "B"), listOf("A", "B"), setOf("A")), listOf("B"))
    check("a late poll does not bring the accepted one back", IncomingQueue.next(listOf("B"), listOf("A", "B"), setOf("A")), listOf("B"))
    check("accepted on another phone or cancelled: gone", IncomingQueue.next(listOf("A", "B", "C"), listOf("A", "C"), none), listOf("A", "C"))
    check("all answered: empty, the page closes", IncomingQueue.next(listOf("A"), emptyList(), none), emptyList<String>())
    if (failures > 0) exitProcess(1)
}
