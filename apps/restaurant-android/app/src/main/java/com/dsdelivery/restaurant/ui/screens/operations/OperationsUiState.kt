package com.dsdelivery.restaurant.ui.screens.operations

import com.dsdelivery.restaurant.data.model.PayeeCard
import com.dsdelivery.restaurant.data.model.RestaurantOperationsConfig
import com.dsdelivery.restaurant.data.model.TimedPause
import com.dsdelivery.restaurant.data.model.WorkingDay

data class OperationsUiState(
    val isLoading: Boolean = false,
    val restaurantName: String = "",
    val restaurantSlug: String = "",
    val currentBaseUrl: String = "",
    val pickupAddress: String? = null,
    val pickupPhone: String? = null,
    val isPaused: Boolean = false,
    val timedPause: TimedPause? = null,
    val pauseBusy: Boolean = false,
    val defaultPrepMinutes: Int = 25,
    val workingDays: List<WorkingDay> = RestaurantOperationsConfig.defaultWorkingDays(),
    /** false = no schedule is saved on the server, so the restaurant is open at any hour whatever the list below shows. */
    val workingHoursSet: Boolean = true,
    /** "Mijoz o‘zi olib ketadi" switch; null = the server does not report it (switch hidden). */
    val customerPickupEnabled: Boolean? = null,
    val pickupBusy: Boolean = false,
    val showPauseConfirmDialog: Boolean = false,
    val pendingPauseState: Boolean = false,
    val editingWorkingDay: WorkingDay? = null,
    val showServerConfigDialog: Boolean = false,
    val showLogoutConfirmDialog: Boolean = false,
    val infoMessage: String? = null,
    val errorMessage: String? = null,
    val backendNotice: String? = null,
    // Stage 8B: payee cards
    val cards: List<PayeeCard> = emptyList(),
    val cardsLoading: Boolean = false,
    val cardsError: String? = null,
    val showAddCardDialog: Boolean = false,
    val addCardBusy: Boolean = false,
    val addCardError: String? = null,
    val busyCardId: String? = null
)
