package com.dsdelivery.admin.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

/**
 * Serializes screen reloads safely across coroutine cancellations.
 * If a background poll is in flight and [run] is called with `force = true` (user pull or post-mutation refresh),
 * one follow-up pass runs immediately when the in-flight pass finishes instead of being silently dropped.
 */
class LoadGate {
    private var inFlight = false
    private var pending = false

    suspend fun run(force: Boolean = false, block: suspend () -> Unit) {
        if (inFlight) {
            if (force) pending = true
            return
        }
        inFlight = true
        try {
            do {
                pending = false
                block()
            } while (pending)
        } finally {
            inFlight = false
            pending = false
        }
    }
}

/**
 * Polls [onPoll] every [intervalMs] only while the host Lifecycle is at least [Lifecycle.State.STARTED].
 * Stops automatically when backgrounded or when [enabled] is false, and refreshes right away on return.
 */
@Composable
fun LifecyclePollEffect(
    vararg keys: Any?,
    intervalMs: Long,
    enabled: Boolean = true,
    onPoll: suspend () -> Unit,
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    val latestOnPoll by rememberUpdatedState(onPoll)
    LaunchedEffect(*keys, enabled, lifecycleOwner) {
        if (!enabled) return@LaunchedEffect
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (isActive) {
                latestOnPoll()
                delay(intervalMs)
            }
        }
    }
}
