package com.dsdelivery.restaurant.data.repository

import com.dsdelivery.restaurant.data.auth.SessionState
import com.dsdelivery.restaurant.data.model.Category
import com.dsdelivery.restaurant.data.model.Product
import com.dsdelivery.restaurant.data.model.SaleAction
import com.dsdelivery.restaurant.data.model.SaleHours
import com.dsdelivery.restaurant.data.model.Resource
import com.dsdelivery.restaurant.data.model.Restaurant
import com.dsdelivery.restaurant.data.model.RestaurantMenu
import kotlinx.coroutines.flow.StateFlow

interface RestaurantRepository {

    // --- Session & Auth (Stage 5A) ---
    val sessionState: StateFlow<SessionState>
    fun isLoggedIn(): Boolean
    fun getSessionRestaurant(): Restaurant?
    suspend fun login(slug: String, password: String): Resource<Restaurant>
    suspend fun restoreSession(): Resource<Restaurant>
    suspend fun logout(): Resource<Unit>
    suspend fun registerPushToken(token: String): Resource<Unit>
    suspend fun clearPushToken(): Resource<Unit>

    // --- Public / Read-Only (Stage 1) ---
    suspend fun getPublicMenu(slug: String): Resource<RestaurantMenu>
    suspend fun getRestaurants(): Resource<List<Restaurant>>
    suspend fun checkHealth(): Resource<Boolean>

    // --- Protected Restaurant Catalog CRUD (Stage 5B) ---
    suspend fun getProducts(includeArchived: Boolean = false): Resource<List<Product>>
    /** Dish photo: [jpeg] is already shrunk. Returns the new (relative) image URL. */
    suspend fun uploadProductImage(productId: String, jpeg: ByteArray): Resource<String>
    suspend fun deleteProductImage(productId: String): Resource<Unit>
    /** Turns a server-relative image path into a full address (see ApiClient.absoluteUrl). */
    fun absoluteUrl(path: String?): String?
    suspend fun createProduct(
        name: String,
        priceSom: Int,
        description: String?,
        categoryId: String?,
        isAvailable: Boolean = true,
        saleHours: SaleHours? = null,
        soldByWeight: Boolean? = null,
        minGrams: Int? = null
    ): Resource<Product>
    suspend fun updateProduct(
        id: String,
        name: String,
        priceSom: Int,
        description: String?,
        categoryId: String?,
        version: Int,
        soldByWeight: Boolean? = null,
        minGrams: Int? = null
    ): Resource<Product>
    suspend fun updateProductAvailability(
        id: String,
        isAvailable: Boolean,
        version: Int? = null
    ): Resource<Product>
    /** The same sale hours for all [productIds] (all or none of them); null = always on sale. */
    suspend fun setSaleHours(productIds: List<String>, hours: SaleHours?): Resource<List<Product>>
    suspend fun setSaleOverride(id: String, action: SaleAction): Resource<Product>
    suspend fun deleteProduct(id: String): Resource<Unit>

    suspend fun getCategories(): Resource<List<Category>>
    suspend fun createCategory(name: String, position: Int? = null): Resource<Category>
    suspend fun updateCategory(id: String, name: String, position: Int, version: Int): Resource<Category>
    suspend fun deleteCategory(id: String, reassignTo: String? = null): Resource<Unit>
    /** Category photo: [jpeg] is already shrunk. Returns the new (relative) image URL. */
    suspend fun uploadCategoryImage(categoryId: String, jpeg: ByteArray): Resource<String>
    suspend fun deleteCategoryImage(categoryId: String): Resource<Unit>

    // --- Stage 4: Orders & Order Details ---
    /** [filter] is one of all|incoming|inProgress|ready|history; [cursor] is the previous page's nextCursor. */
    suspend fun getOrders(filter: String = "all", cursor: String? = null): Resource<com.dsdelivery.restaurant.data.model.OrdersPage>
    suspend fun getOrder(id: String): Resource<com.dsdelivery.restaurant.data.model.Order>

    /** Actions return the server's updated order. [expectedStatus] is the status the user was looking at. */
    /** [prepMinutes] null = use the restaurant's default preparation time (set in Sozlamalar). */
    suspend fun acceptOrder(id: String, prepMinutes: Int?, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun rejectOrder(id: String, reasonCode: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun setOrderPreparing(id: String, prepMinutes: Int?, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    /** "Ready in [minutes] minutes" (5..60), counted from now; allowed while the order is being cooked. */
    /** "Bitta taom tugagan". [menu]: TODAY | UNTIL_ON | NONE. */
    suspend fun askShortage(id: String, itemIds: List<String>, menu: String): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun withdrawShortage(id: String): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun seeShortage(id: String): Resource<com.dsdelivery.restaurant.data.model.Order>
    /** Customers' answers nobody confirmed yet. */
    suspend fun getShortageAnswers(): Resource<List<com.dsdelivery.restaurant.data.model.ShortageAnswer>>
    suspend fun setPrepTime(id: String, minutes: Int?, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    /** [selfDelivery] = the restaurant brings it itself (allowed only when the customer allowed walking); false = the taxi is called, as always. */
    suspend fun setOrderReady(id: String, expectedStatus: String?, selfDelivery: Boolean = false): Resource<com.dsdelivery.restaurant.data.model.Order>

    /** Walking delivery: "Yetkazildi". The restaurant is the only one who can confirm it. */
    suspend fun setSelfDelivered(id: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun setPickedUp(id: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>

    /** The restaurant explicitly confirms the real bank credit. Cooking then starts by itself. */
    suspend fun verifyPayment(id: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun cancelOrder(id: String, reasonCode: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun approveRefund(id: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun rejectRefund(id: String, reasonCode: String, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>
    suspend fun uploadRefundReceipt(id: String, receiptJpeg: ByteArray, expectedStatus: String?): Resource<com.dsdelivery.restaurant.data.model.Order>

    // --- Stage 4: Operations & Settings ---
    /** Pause, extend or resume; the answer is the state the server saved. */
    suspend fun updateRestaurantStatus(request: com.dsdelivery.restaurant.data.api.dto.UpdateStatusRequestDto): Resource<com.dsdelivery.restaurant.data.model.RestaurantOperationsConfig>
    suspend fun updateCustomerPickup(enabled: Boolean): Resource<Unit>
    suspend fun getOperationsConfig(): Resource<com.dsdelivery.restaurant.data.model.RestaurantOperationsConfig>
    suspend fun updateWorkingHours(workingDays: List<com.dsdelivery.restaurant.data.model.WorkingDay>): Resource<Unit>
    suspend fun updateDefaultPrepMinutes(minutes: Int): Resource<Unit>

    // --- Stage 8B: payee cards ---
    suspend fun getCards(): Resource<List<com.dsdelivery.restaurant.data.model.PayeeCard>>
    suspend fun addCard(number: String, holderName: String): Resource<com.dsdelivery.restaurant.data.model.PayeeCard>
    suspend fun setCardActive(id: String, active: Boolean): Resource<com.dsdelivery.restaurant.data.model.PayeeCard>

    // --- Stage 4: Finance ---
    suspend fun getFinanceSummary(filter: com.dsdelivery.restaurant.data.model.FinanceDateFilter): Resource<com.dsdelivery.restaurant.data.model.FinanceSummary>

    // --- Moliya behind a 4-digit code (owner decision 2026-11-05) ---
    suspend fun getFinanceState(): Resource<com.dsdelivery.restaurant.data.api.dto.FinanceStateDto>
    suspend fun setManagerLocks(locks: com.dsdelivery.restaurant.data.api.dto.ManagerLocksDto): Resource<com.dsdelivery.restaurant.data.api.dto.FinanceStateDto>
    suspend fun unlockFinance(pin: String): com.dsdelivery.restaurant.data.model.FinanceUnlock
    /** Best effort: the server also closes the window by itself after 10 idle minutes. */
    suspend fun lockFinance()
    /** On Resource.Error whose cause is an HttpException with code 423 the code must be entered again ([isFinanceLocked]). */
    suspend fun getFinanceOverview(): Resource<com.dsdelivery.restaurant.data.api.dto.FinanceOverviewDto>
    suspend fun getFinanceLedger(filter: String, from: String?, to: String?, cursor: String?): Resource<com.dsdelivery.restaurant.data.api.dto.LedgerDto>

    // --- Missed orders (read-only) ---
    suspend fun getMissedOrders(period: String): Resource<com.dsdelivery.restaurant.data.api.dto.MissedReportDto>

    // --- Ratings (read-only) ---
    suspend fun getRatings(): Resource<com.dsdelivery.restaurant.data.model.RatingsReport>

    // --- Conversations ---
    suspend fun getChats(): Resource<com.dsdelivery.restaurant.data.api.dto.ChatListDto>
    suspend fun getChat(id: String): Resource<com.dsdelivery.restaurant.data.api.dto.ChatThreadDto>
    /** [key] stays the same when the message is repeated after a lost answer. */
    suspend fun sendChatMessage(target: com.dsdelivery.restaurant.data.chat.ChatTarget, text: String, topic: String?, key: String): Resource<Unit>
    suspend fun requestSupportCall(phone: String, key: String): Resource<Unit>
    suspend fun cancelChatCall(messageId: String): Resource<Unit>
    suspend fun moveChatToDs(id: String, reason: String): Resource<Unit>

    // --- Table reservations ---
    suspend fun getReservations(): Resource<com.dsdelivery.restaurant.data.model.ReservationsReport>
    suspend fun markReservationSeen(id: String): Resource<Unit>
    suspend fun confirmReservationPayment(id: String): Resource<Unit>
    suspend fun cancelReservation(id: String, reason: String?): Resource<Unit>
    suspend fun updateReservationSettings(enabled: Boolean, depositSom: Int): Resource<Unit>
}
