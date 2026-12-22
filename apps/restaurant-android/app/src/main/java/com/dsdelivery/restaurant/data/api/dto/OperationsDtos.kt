package com.dsdelivery.restaurant.data.api.dto

import android.os.SystemClock
import com.dsdelivery.restaurant.data.model.PauseChoice
import com.dsdelivery.restaurant.data.model.RestaurantOperationsConfig
import com.dsdelivery.restaurant.data.model.TimedPause
import com.dsdelivery.restaurant.data.model.WorkingDay
import com.google.gson.annotations.SerializedName

// Stage 6C: GET/PATCH/PUT /api/v1/restaurant/operations*

data class WorkingDayDto(
    @SerializedName("dayOfWeek") val dayOfWeek: Int,
    @SerializedName("isOpen") val isOpen: Boolean,
    @SerializedName("openTime") val openTime: String,
    @SerializedName("closeTime") val closeTime: String
)

data class OperationsResponseDto(
    @SerializedName("isPaused") val isPaused: Boolean? = null,
    /** Timed pause (older servers omit all three). */
    @SerializedName("pausedUntilTime") val pausedUntilTime: String? = null,
    @SerializedName("pausedUntilToday") val pausedUntilToday: Boolean? = null,
    @SerializedName("pauseSecondsLeft") val pauseSecondsLeft: Long? = null,
    @SerializedName("defaultPrepMinutes") val defaultPrepMinutes: Int? = null,
    @SerializedName("workingDays") val workingDays: List<WorkingDayDto>? = null,
    /** false = the server has no saved schedule (restaurant always open); older servers omit it, which counts as saved. */
    @SerializedName("workingHoursSet") val workingHoursSet: Boolean? = null,
    /** "O‘zim olib ketaman" offered to this restaurant's customers; older servers omit it (the switch is then hidden). */
    @SerializedName("customerPickupEnabled") val customerPickupEnabled: Boolean? = null
)

data class UpdateCustomerPickupRequestDto(@SerializedName("enabled") val enabled: Boolean)

/** At most one of the durations; none = paused until somebody switches it on. Null fields are not sent. */
data class UpdateStatusRequestDto(
    @SerializedName("isPaused") val isPaused: Boolean,
    @SerializedName("minutes") val minutes: Int? = null,
    @SerializedName("nextDay") val nextDay: Boolean? = null,
    @SerializedName("extendMinutes") val extendMinutes: Int? = null
)

fun PauseChoice.toRequest() = UpdateStatusRequestDto(
    isPaused = true,
    minutes = when (this) { PauseChoice.HALF_HOUR -> 30; PauseChoice.HOUR -> 60; else -> null },
    nextDay = if (this == PauseChoice.NEXT_DAY) true else null
)

data class UpdatePrepTimeRequestDto(@SerializedName("defaultPrepMinutes") val defaultPrepMinutes: Int)

data class UpdateWorkingHoursRequestDto(@SerializedName("days") val days: List<WorkingDayDto>)

fun WorkingDay.toDto() = WorkingDayDto(dayOfWeek, isOpen, openTime, closeTime)

fun OperationsResponseDto.toDomain(): RestaurantOperationsConfig {
    val left = pauseSecondsLeft?.times(1000)
    val names = RestaurantOperationsConfig.defaultWorkingDays().associate { it.dayOfWeek to it.dayName }
    return RestaurantOperationsConfig(
        isPaused = isPaused ?: false,
        timedPause = if (isPaused == true && left != null && pausedUntilTime != null) {
            TimedPause(pausedUntilTime, pausedUntilToday ?: true, SystemClock.elapsedRealtime() + left, left)
        } else null,
        defaultPrepMinutes = defaultPrepMinutes ?: 25,
        workingDays = workingDays
            ?.map { WorkingDay(it.dayOfWeek, names[it.dayOfWeek] ?: "", it.isOpen, it.openTime, it.closeTime) }
            ?.sortedBy { it.dayOfWeek }
            ?: RestaurantOperationsConfig.defaultWorkingDays(),
        workingHoursSet = workingHoursSet ?: true,
        customerPickupEnabled = customerPickupEnabled
    )
}
