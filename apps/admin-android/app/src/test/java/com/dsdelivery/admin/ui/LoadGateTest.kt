package com.dsdelivery.admin.ui

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

class LoadGateTest {
    @Test fun resetsAfterCancellationSoNextLoadRuns() = runTest {
        val gate = LoadGate()
        val started = CompletableDeferred<Unit>()
        val neverCompletes = CompletableDeferred<Unit>()

        val job = launch {
            gate.run {
                started.complete(Unit)
                neverCompletes.await()
            }
        }
        started.await()
        job.cancelAndJoin()

        var ran = false
        gate.run { ran = true }
        assertEquals(true, ran)
    }

    @Test fun forceQueuesFollowUpWhileInFlightWhereasNonForceDeduplicates() = runTest {
        val gate = LoadGate()
        val started = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        var count = 0

        val job = launch {
            gate.run {
                count++
                if (count == 1) {
                    started.complete(Unit)
                    release.await()
                }
            }
        }
        started.await()

        gate.run(force = false) { count++ }
        gate.run(force = true) { count++ }
        gate.run(force = true) { count++ }
        release.complete(Unit)
        job.join()

        assertEquals(2, count)
    }
}
