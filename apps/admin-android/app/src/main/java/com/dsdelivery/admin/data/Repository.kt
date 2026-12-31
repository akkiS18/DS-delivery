package com.dsdelivery.admin.data

import com.dsdelivery.admin.BuildConfig
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.PUT
import retrofit2.http.Query
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.util.concurrent.TimeUnit

interface AdminApi {
    @POST("api/v1/admin/auth/request-code") suspend fun requestCode(@Body body: RequestCodeRequest): Response<RequestCodeResponse>
    @POST("api/v1/admin/auth/verify") suspend fun verify(@Body body: VerifyRequest): Response<VerifyResponse>
    @POST("api/v1/admin/auth/staging-enter") suspend fun stagingEnter(@Body body: StagingEnterRequest): Response<VerifyResponse>
    @POST("api/v1/admin/auth/logout") suspend fun logout(): Response<Unit>
    @POST("api/v1/admin/auth/logout-all") suspend fun logoutAll(): Response<LogoutAllResponse>
    @GET("api/v1/admin/attention") suspend fun attention(): Response<AttentionResponse>
    @GET("api/v1/admin/today") suspend fun today(): Response<TodayDto>
    @GET("api/v1/admin/orders") suspend fun orderHistory(
        @Query("period") period: String,
        @Query("stage") stage: String,
        @Query("q") q: String?,
        @Query("offset") offset: Int,
        @Query("limit") limit: Int,
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
        @Query("restaurantId") restaurantId: String? = null,
        @Query("payment") payment: String? = null,
        @Query("delivery") delivery: String? = null,
    ): Response<OrderHistoryResponse>
    @GET("api/v1/admin/reports") suspend fun reports(
        @Query("from") from: String?,
        @Query("to") to: String?,
        @Query("all") all: String?,
        @Query("restaurantId") restaurantId: String?,
    ): Response<AdminReportResponse>
    @GET("api/v1/admin/reports/export.csv") suspend fun exportReportCsv(
        @Query("from") from: String?,
        @Query("to") to: String?,
        @Query("all") all: String?,
        @Query("restaurantId") restaurantId: String?,
    ): Response<ResponseBody>
    @POST("api/v1/admin/attention/ack") suspend fun ack(@Body body: AckRequest): Response<AckResponse>
    @POST("api/v1/admin/attention/resolve") suspend fun resolve(@Body body: ResolveRequest): Response<ResolveResponse>
    @PUT("api/v1/admin/attention/quiet-hours") suspend fun quietHours(@Body body: QuietRequest): Response<QuietResponse>

    @GET("api/v1/admin/money") suspend fun money(): Response<MoneyResponse>
    @POST("api/v1/admin/money/reviews/{id}/link") suspend fun linkReview(@Path("id") id: String, @Body body: LinkRequest): Response<LinkResponse>
    @POST("api/v1/admin/money/reviews/{id}/handle") suspend fun handleReview(@Path("id") id: String, @Body body: HandleReviewRequest): Response<HandleReviewResponse>
    @GET("api/v1/admin/cards") suspend fun cards(): Response<CardsResponse>
    @GET("api/v1/admin/cards/{id}") suspend fun cardDetail(@Path("id") id: String): Response<CardDetailDto>
    @POST("api/v1/admin/cards/{id}/decision") suspend fun decideCard(@Path("id") id: String, @Body body: DecisionRequest): Response<DecisionResponse>
    @GET("api/v1/admin/pool") suspend fun pool(): Response<PoolResponse>
    @POST("api/v1/admin/pool/cards") suspend fun addPlatformCard(@Body body: PlatformCardRequest): Response<PlatformCardResponse>
    @POST("api/v1/admin/pool/collect") suspend fun collect(@Body body: CollectRequest): Response<CollectResponse>

    @GET("api/v1/admin/settings") suspend fun settings(): Response<SettingsDto>
    @PUT("api/v1/admin/settings/payments") suspend fun setPayments(@Body body: OpenRequest): Response<SettingsChangeResponse>
    @PUT("api/v1/admin/settings/cash") suspend fun setCash(@Body body: EnabledRequest): Response<SettingsChangeResponse>
    @PUT("api/v1/admin/settings/cash-max") suspend fun setCashMax(@Body body: CashMaxRequest): Response<SettingsChangeResponse>
    @PUT("api/v1/admin/settings/fee") suspend fun setFee(@Body body: FeeRequest): Response<SettingsChangeResponse>
    @PUT("api/v1/admin/settings/taxi-mode") suspend fun setTaxiMode(@Body body: ModeRequest): Response<SettingsChangeResponse>
    @PUT("api/v1/admin/settings/ranking") suspend fun setRanking(@Body body: EnabledRequest): Response<SettingsChangeResponse>
    @GET("api/v1/admin/ratings") suspend fun ratings(): Response<RatingsDto>
    @GET("api/v1/admin/restaurants") suspend fun restaurants(): Response<RestaurantsResponse>
    @PUT("api/v1/admin/restaurants/{id}/active") suspend fun setRestaurantActive(@Path("id") id: String, @Body body: ActiveRequest): Response<ActiveResponse>
    @PUT("api/v1/admin/restaurants/{id}/pause") suspend fun pauseRestaurant(@Path("id") id: String, @Body body: RestaurantPauseRequest): Response<RestaurantPauseResponse>
    @POST("api/v1/admin/restaurants") suspend fun createRestaurant(@Body body: CreateRestaurantRequest): Response<CredentialResponse>
    @PUT("api/v1/admin/restaurants/{id}/contact") suspend fun setRestaurantContact(@Path("id") id: String, @Body body: RestaurantContactRequest): Response<NameResponse>
    @POST("api/v1/admin/restaurants/{id}/password") suspend fun resetPassword(@Path("id") id: String): Response<CredentialResponse>
    @POST("api/v1/admin/restaurants/{id}/finance-pin") suspend fun issueFinancePin(@Path("id") id: String): Response<FinancePinResponse>
    @PUT("api/v1/admin/restaurants/{id}/staff") suspend fun linkStaff(@Path("id") id: String, @Body body: StaffRequest): Response<NameResponse>
    @PUT("api/v1/admin/restaurants/{id}/image") suspend fun setRestaurantImage(@Path("id") id: String, @Body body: RequestBody): Response<ImageResponse>
    @GET("api/v1/admin/restaurants/{id}/removal") suspend fun removalPlan(@Path("id") id: String): Response<RemovalPlanResponse>
    @POST("api/v1/admin/restaurants/{id}/remove") suspend fun removeRestaurant(@Path("id") id: String, @Body body: RemoveRequest): Response<RemoveResponse>
    @GET("api/v1/admin/tickets") suspend fun tickets(): Response<InboxResponse>
    @GET("api/v1/admin/tickets/history") suspend fun ticketHistory(@Query("cursor") cursor: String?, @Query("q") q: String?): Response<TicketHistoryResponse>
    @GET("api/v1/admin/tickets/{id}") suspend fun ticket(@Path("id") id: String): Response<ThreadDto>
    @POST("api/v1/admin/tickets/{id}/claim") suspend fun claimTicket(@Path("id") id: String, @Body body: KeyRequest): Response<TicketActionResponse>
    @POST("api/v1/admin/tickets/{id}/resolve") suspend fun resolveTicket(@Path("id") id: String, @Body body: KeyRequest): Response<TicketActionResponse>
    @POST("api/v1/admin/tickets/{id}/reopen") suspend fun reopenTicket(@Path("id") id: String, @Body body: KeyRequest): Response<TicketActionResponse>
    @POST("api/v1/admin/tickets/{id}/reassign") suspend fun reassignTicket(@Path("id") id: String, @Body body: ReassignRequest): Response<TicketActionResponse>
    @POST("api/v1/admin/tickets/{id}/reply") suspend fun replyTicket(@Path("id") id: String, @Body body: ReplyRequest): Response<TicketActionResponse>
    @POST("api/v1/admin/tickets/{id}/messages/{messageId}/delete") suspend fun deleteTicketMessage(@Path("id") id: String, @Path("messageId") messageId: String): Response<TicketActionResponse>
    @POST("api/v1/admin/orders/{code}/act") suspend fun adminOrderAct(@Path("code") code: String, @Body body: AdminActRequest): Response<AdminActResponse>
    @POST("api/v1/admin/orders/{code}/address/preview") suspend fun previewAddress(@Path("code") code: String, @Body body: PlaceRequest): Response<AddressPriceDto>
    @POST("api/v1/admin/orders/{code}/address") suspend fun changeAddress(@Path("code") code: String, @Body body: NewAddressRequest): Response<AddressChangedDto>
    @POST("api/v1/admin/orders/{code}/chat") suspend fun orderChat(@Path("code") code: String, @Body body: ReplyRequest): Response<OrderChatResponse>
    @GET("api/v1/admin/restaurant-chats") suspend fun restaurantChats(@Query("kind") kind: String): Response<RestaurantChatsResponse>
    @GET("api/v1/admin/restaurant-chats/{id}") suspend fun restaurantChat(@Path("id") id: String): Response<RestaurantThreadDto>
    @POST("api/v1/admin/restaurant-chats/{id}/messages") suspend fun replyRestaurant(@Path("id") id: String, @Body body: ReplyRequest): Response<TicketActionResponse>
    @POST("api/v1/admin/restaurant-chats/calls/{id}/done") suspend fun restaurantCallDone(@Path("id") id: String): Response<RestaurantChatSentDto>
    @POST("api/v1/admin/restaurants/{id}/chat") suspend fun writeToRestaurant(@Path("id") id: String, @Body body: ReplyRequest): Response<RestaurantChatSentDto>
    @GET("api/v1/admin/taxi/problems") suspend fun taxiProblems(): Response<ProblemsResponse>
    @GET("api/v1/admin/taxi/problems/{id}") suspend fun taxiProblem(@Path("id") id: String): Response<ProblemDetailDto>
    @POST("api/v1/admin/taxi/problems/{id}/recover") suspend fun taxiRecover(@Path("id") id: String, @Body body: RecoverRequest): Response<RecoverResponse>
    @GET("api/v1/admin/taxi/companies") suspend fun taxiCompanies(): Response<CompaniesResponse>
    @POST("api/v1/admin/taxi/companies") suspend fun createTaxiCompany(@Body body: NameRequest): Response<TaxiCredentialResponse>
    @POST("api/v1/admin/taxi/companies/{id}/password") suspend fun resetTaxiPassword(@Path("id") id: String): Response<TaxiCredentialResponse>
    @GET("api/v1/admin/taxi/companies/{id}/removal") suspend fun taxiRemovalPlan(@Path("id") id: String): Response<RemovalPlanResponse>
    @POST("api/v1/admin/taxi/companies/{id}/remove") suspend fun removeTaxiCompany(@Path("id") id: String, @Body body: RemoveRequest): Response<RemoveResponse>
    @GET("api/v1/admin/refunds") suspend fun refunds(): Response<RefundsResponse>
    @GET("api/v1/admin/refunds/{id}") suspend fun refund(@Path("id") id: String): Response<RefundDetailDto>
    @POST("api/v1/admin/refunds/{id}/confirm") suspend fun confirmRefund(@Path("id") id: String, @Body body: ConfirmRefundRequest): Response<OkResponse>
    @POST("api/v1/admin/refunds/{id}/sent") suspend fun sentRefund(@Path("id") id: String, @Body body: SentRefundRequest): Response<OkResponse>
    @GET("api/v1/admin/payouts") suspend fun payouts(
        @Query("days") days: Int? = null,
        @Query("from") from: String? = null,
        @Query("to") to: String? = null,
    ): Response<PayoutsResponse>
    @GET("api/v1/admin/payouts/{date}/{restaurantId}") suspend fun payoutDay(@Path("date") date: String, @Path("restaurantId") restaurantId: String): Response<PayoutDetailDto>
    @POST("api/v1/admin/payouts/{date}/{restaurantId}/paid") suspend fun markPaid(@Path("date") date: String, @Path("restaurantId") restaurantId: String, @Body body: PaidRequest): Response<PaidResponse>
    @POST("api/v1/admin/payout-cards/{restaurantId}") suspend fun setPayoutCard(@Path("restaurantId") restaurantId: String, @Body body: PayoutCardRequest): Response<PayoutCardResponse>
    @POST("api/v1/admin/payouts/{date}/{restaurantId}/unpaid") suspend fun unmarkPaid(@Path("date") date: String, @Path("restaurantId") restaurantId: String, @Body body: NoteRequest): Response<OkResponse>
    @GET("api/v1/admin/customers") suspend fun customers(@Query("q") q: String?): Response<CustomersResponse>
    @GET("api/v1/admin/customers/{id}") suspend fun customer(@Path("id") id: String): Response<CustomerDetailDto>
    @POST("api/v1/admin/customers/{id}/strikes") suspend fun addStrike(@Path("id") id: String, @Body body: StrikeRequest): Response<StandingResponse>
    @POST("api/v1/admin/customers/{id}/strikes/{strikeId}/revoke") suspend fun revokeStrike(@Path("id") id: String, @Path("strikeId") strikeId: String, @Body body: NoteRequest): Response<StandingResponse>
    @POST("api/v1/admin/customers/{id}/block") suspend fun blockCustomer(@Path("id") id: String, @Body body: NoteRequest): Response<StandingResponse>
    @POST("api/v1/admin/customers/{id}/unblock") suspend fun unblockCustomer(@Path("id") id: String, @Body body: NoteRequest): Response<StandingResponse>
    @GET("api/v1/admin/commission") suspend fun commission(): Response<StatementsResponse>
    @POST("api/v1/admin/commission/{id}/settle") suspend fun settle(@Path("id") id: String, @Body body: SettleRequest): Response<SettleResponse>

    @GET("api/v1/admin/landmarks") suspend fun landmarks(): Response<LandmarksResponse>
    @POST("api/v1/admin/landmarks") suspend fun createLandmark(@Body body: CreateLandmarkRequest): Response<CreatedResponse>
    @PUT("api/v1/admin/landmarks/{id}") suspend fun updateLandmark(@Path("id") id: String, @Body body: PatchLandmarkRequest): Response<OkResponse>
    @DELETE("api/v1/admin/landmarks/{id}") suspend fun deleteLandmark(@Path("id") id: String): Response<OkResponse>
    @GET("api/v1/admin/promo") suspend fun promo(): Response<PromoOverviewDto>
    @POST("api/v1/admin/promo/promotions") suspend fun createPromotion(@Body body: CreatePromoRequest): Response<CreatedResponse>
    @PUT("api/v1/admin/promo/promotions/{id}") suspend fun updatePromotion(@Path("id") id: String, @Body body: PatchPromoRequest): Response<OkResponse>
    @DELETE("api/v1/admin/promo/promotions/{id}") suspend fun deletePromotion(@Path("id") id: String): Response<OkResponse>
    @POST("api/v1/admin/promo/banners") suspend fun createSlide(@Body body: CreateSlideRequest): Response<CreatedResponse>
    @PUT("api/v1/admin/promo/banners/{id}") suspend fun updateSlide(@Path("id") id: String, @Body body: PatchSlideRequest): Response<OkResponse>
    @DELETE("api/v1/admin/promo/banners/{id}") suspend fun deleteSlide(@Path("id") id: String): Response<OkResponse>
    @PUT("api/v1/admin/promo/banners/{id}/image") suspend fun setSlideImage(@Path("id") id: String, @Body body: RequestBody): Response<ImageResponse>
    @PUT("api/v1/admin/promo/banners/{id}/cutout") suspend fun setSlideCutout(@Path("id") id: String, @Body body: RequestBody): Response<ImageResponse>
    @GET("api/v1/admin/promo/banners/{id}/dishes") suspend fun slideDishes(@Path("id") id: String): Response<SlideDishesResponse>
    @GET("api/v1/admin/promo/banners/{id}/image") suspend fun slideImage(@Path("id") id: String): Response<ResponseBody>

    // DS Kuryer K1. Bodies that may carry an explicit null (clear a limit, a price or a point) go as ready JSON (see Repository.json).
    @GET("api/v1/admin/couriers") suspend fun couriers(): Response<CouriersResponse>
    @POST("api/v1/admin/couriers") suspend fun createCourier(@Body body: CreateCourierRequest): Response<CourierCredentialResponse>
    @PATCH("api/v1/admin/couriers/{id}") suspend fun updateCourier(@Path("id") id: String, @Body body: RequestBody): Response<CourierResponse>
    @POST("api/v1/admin/couriers/{id}/password") suspend fun resetCourierPassword(@Path("id") id: String): Response<CourierCredentialResponse>
    @PUT("api/v1/admin/couriers/{id}/photo/{kind}") suspend fun setCourierPhoto(@Path("id") id: String, @Path("kind") kind: String, @Body body: RequestBody): Response<CourierPhotoResponse>
    @GET("api/v1/admin/courier-zones") suspend fun zoneBoard(): Response<ZoneBoardResponse>
    @POST("api/v1/admin/courier-zones") suspend fun createZone(@Body body: RequestBody): Response<ZoneResponse>
    @PATCH("api/v1/admin/courier-zones/{id}") suspend fun updateZone(@Path("id") id: String, @Body body: RequestBody): Response<ZoneResponse>
    @GET("api/v1/admin/delivery-surge") suspend fun surge(): Response<SurgeResponse>
    @PUT("api/v1/admin/delivery-surge") suspend fun setSurge(@Body body: RequestBody): Response<SurgeResponse>
    @GET("api/v1/admin/km-tariff") suspend fun kmTariff(): Response<KmTariffResponse>
    @PUT("api/v1/admin/km-tariff") suspend fun setKmTariff(@Body body: KmTariffPatch): Response<KmTariffResponse>
    @GET("api/v1/admin/courier-zones/quote") suspend fun courierQuote(@Query("restaurantId") restaurantId: String, @Query("lat") lat: Double, @Query("lng") lng: Double): Response<CourierQuoteResponse>
    @GET("api/v1/admin/courier-points") suspend fun restaurantPoints(): Response<RestaurantPointsResponse>
    @PUT("api/v1/admin/courier-points/{id}") suspend fun setRestaurantPoint(@Path("id") id: String, @Body body: RequestBody): Response<RestaurantPointResponse>
    @GET("api/v1/admin/courier-settings") suspend fun courierSettings(): Response<CourierSettingsResponse>
    @PUT("api/v1/admin/courier-settings") suspend fun setCourierSettings(@Body body: CourierSettingsPatch): Response<CourierSettingsResponse>
    @GET("api/v1/admin/courier-money") suspend fun courierMoney(): Response<CourierMoneyResponse>
    @POST("api/v1/admin/courier-money/{id}/handover") suspend fun courierHandover(@Path("id") id: String, @Body body: CourierHandoverRequest): Response<CourierHandoverResponse>
    @POST("api/v1/admin/courier-money/{id}/payout") suspend fun courierPayout(@Path("id") id: String, @Body body: CourierPayoutRequest): Response<CourierPayoutResponse>
    @POST("api/v1/admin/courier-taxi-fallbacks/{id}/settle") suspend fun settleTaxiFallback(@Path("id") id: String, @Body body: CourierTaxiFallbackSettleRequest): Response<CourierTaxiFallbackSettleResponse>
    @POST("api/v1/admin/courier-settings/platform-cards") suspend fun switchPlatformCards(@Body body: RequestBody): Response<BulkPlatformCardsResponse>
    @GET("api/v1/admin/courier-deliveries") suspend fun courierDeliveries(): Response<CourierDeliveriesResponse>
    @POST("api/v1/admin/courier-deliveries/{id}/assign") suspend fun assignCourierDelivery(@Path("id") id: String, @Body body: CourierAssignRequest): Response<CourierAssignResponse>
    @POST("api/v1/admin/courier-deliveries/{id}/lost") suspend fun markCourierLost(@Path("id") id: String, @Body body: RequestBody): Response<MarkLostResponse>
    @GET("api/v1/admin/courier-board") suspend fun courierBoard(): Response<CourierBoardResponse>
    @GET("api/v1/admin/courier-stats") suspend fun courierStats(@Query("days") days: Int): Response<CourierStatsResponse>
    @GET("api/v1/admin/couriers/{id}/strikes") suspend fun courierStrikes(@Path("id") id: String): Response<CourierStrikesResponse>
    @POST("api/v1/admin/couriers/{id}/strikes") suspend fun addCourierStrike(@Path("id") id: String, @Body body: AddStrikeRequest): Response<AddStrikeResponse>
    @POST("api/v1/admin/courier-strikes/{id}/revoke") suspend fun revokeCourierStrike(@Path("id") id: String): Response<ChangedFlagResponse>
    @POST("api/v1/admin/couriers/{id}/unblock") suspend fun unblockCourier(@Path("id") id: String): Response<ChangedFlagResponse>
    @POST("api/v1/admin/courier-test-orders") suspend fun createCourierTestOrder(@Body body: CreateCourierTestOrderRequest): Response<CreateCourierTestOrderResponse>
}

sealed interface ApiResult<out T> {
    data class Ok<T>(val data: T) : ApiResult<T>
    /** The session is gone (signed out elsewhere, closed with /logoutall, expired): sign in again. */
    data object Unauthorized : ApiResult<Nothing>
    data class Locked(val retryAfterSeconds: Int) : ApiResult<Nothing>
    data class Failed(
        val code: Int, val error: String?, val message: String?, val count: Int? = null,
        val blockers: List<String>? = null, val amountSom: Long? = null,
        /** The one extra word some refusals carry (TELEGRAM_TAKEN: the other restaurant's slug; REMOVAL_BLOCKED: the reason). */
        val detail: String? = null,
    ) : ApiResult<Nothing>
    /** No connection / timeout. */
    data object Offline : ApiResult<Nothing>
}

/** All server calls. Never logs bodies, never stores the code. */
class Repository(private val session: SessionStore) {

    private val gson = Gson()
    /** Keeps explicit nulls ("no limit", "clear this price"), which the plain converter would drop. */
    private val gsonNulls: Gson = GsonBuilder().serializeNulls().create()
    private fun json(value: Any?): RequestBody = gsonNulls.toJson(value).toRequestBody("application/json".toMediaType())

    private val auth = Interceptor { chain ->
        val token = session.token
        val path = chain.request().url.encodedPath
        val open = path.endsWith("/auth/request-code") || path.endsWith("/auth/verify") || path.endsWith("/auth/staging-enter")
        val req = if (!token.isNullOrBlank() && !open) {
            chain.request().newBuilder().header("Authorization", "Bearer $token").build()
        } else chain.request()
        chain.proceed(req)
    }

    private val http = OkHttpClient.Builder()
        .addInterceptor(auth)
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private val api: AdminApi = Retrofit.Builder()
        .baseUrl(BuildConfig.API_BASE_URL.trimEnd('/') + "/")
        .client(http)
        .addConverterFactory(GsonConverterFactory.create(gson))
        .build()
        .create(AdminApi::class.java)

    private suspend fun <T> call(block: suspend () -> Response<T>): ApiResult<T> = try {
        val r = block()
        when {
            r.isSuccessful -> {
                @Suppress("UNCHECKED_CAST")
                ApiResult.Ok(r.body() ?: (Unit as T))
            }
            r.code() == 401 -> ApiResult.Unauthorized
            else -> {
                val body = runCatching { gson.fromJson(r.errorBody()?.string(), ApiErrorBody::class.java) }.getOrNull()
                if (r.code() == 429) ApiResult.Locked(body?.retryAfterSeconds ?: 900)
                else ApiResult.Failed(r.code(), body?.error, body?.message, body?.count, body?.blockers, body?.amountSom, body?.otherSlug ?: body?.reason ?: body?.assignedAdminName ?: body?.number?.toString() ?: body?.zoneName)
            }
        }
    } catch (e: IOException) {
        ApiResult.Offline
    } catch (e: RuntimeException) {
        ApiResult.Failed(0, null, null)
    }

    suspend fun requestCode(telegramUserId: String): ApiResult<RequestCodeResponse> =
        call { api.requestCode(RequestCodeRequest(telegramUserId.trim())) }

    suspend fun verify(telegramUserId: String, code: String, deviceName: String?): ApiResult<VerifyResponse> {
        val r = call { api.verify(VerifyRequest(telegramUserId.trim(), code.trim(), deviceName)) }
        // On the login screen a 401 means "wrong code", not "session expired".
        return if (r is ApiResult.Unauthorized) ApiResult.Failed(401, "INVALID_CODE", null) else r
    }

    suspend fun stagingEnter(deviceName: String?): ApiResult<VerifyResponse> =
        call { api.stagingEnter(StagingEnterRequest(deviceName)) }

    suspend fun logout(): ApiResult<Unit> = call { api.logout() }
    suspend fun logoutAll(): ApiResult<LogoutAllResponse> = call { api.logoutAll() }
    suspend fun attention(): ApiResult<AttentionResponse> = call { api.attention() }
    suspend fun today(): ApiResult<TodayDto> = call { api.today() }
    suspend fun orderHistory(
        period: String = "ALL",
        stage: String = "ALL",
        q: String? = null,
        offset: Int = 0,
        limit: Int = 30,
        from: String? = null,
        to: String? = null,
        restaurantId: String? = null,
        payment: String? = null,
        delivery: String? = null,
    ): ApiResult<OrderHistoryResponse> = call {
        api.orderHistory(
            period = period,
            stage = stage,
            q = q?.trim()?.ifEmpty { null },
            offset = offset,
            limit = limit,
            from = from,
            to = to,
            restaurantId = restaurantId,
            payment = payment,
            delivery = delivery,
        )
    }
    suspend fun reports(
        from: String? = null,
        to: String? = null,
        all: Boolean = false,
        restaurantId: String? = null,
    ): ApiResult<AdminReportResponse> = call {
        api.reports(
            from = if (all) null else from,
            to = if (all) null else to,
            all = if (all) "1" else null,
            restaurantId = restaurantId,
        )
    }
    suspend fun exportReportCsv(
        from: String? = null,
        to: String? = null,
        all: Boolean = false,
        restaurantId: String? = null,
    ): ApiResult<ByteArray> = when (val r = call {
        api.exportReportCsv(
            from = if (all) null else from,
            to = if (all) null else to,
            all = if (all) "1" else null,
            restaurantId = restaurantId,
        )
    }) {
        is ApiResult.Ok -> try {
            ApiResult.Ok(withContext(Dispatchers.IO) { r.data.bytes() })
        } catch (_: IOException) {
            ApiResult.Offline
        }
        is ApiResult.Unauthorized -> r
        is ApiResult.Locked -> r
        is ApiResult.Failed -> r
        is ApiResult.Offline -> r
    }
    suspend fun ack(key: String, minutes: Int?): ApiResult<AckResponse> = call { api.ack(AckRequest(key, minutes)) }
    suspend fun resolve(key: String): ApiResult<ResolveResponse> = call { api.resolve(ResolveRequest(key)) }
    suspend fun setQuietHours(off: Boolean, from: String?, to: String?): ApiResult<QuietResponse> =
        call { api.quietHours(if (off) QuietRequest(off = true) else QuietRequest(from = from, to = to)) }

    suspend fun money(): ApiResult<MoneyResponse> = call { api.money() }
    suspend fun handleReview(id: String, action: String, note: String): ApiResult<HandleReviewResponse> =
        call { api.handleReview(id, HandleReviewRequest(action, note.trim())) }
    suspend fun linkReview(id: String, orderId: String): ApiResult<LinkResponse> = call { api.linkReview(id, LinkRequest(orderId)) }
    suspend fun cards(): ApiResult<CardsResponse> = call { api.cards() }
    suspend fun cardDetail(id: String): ApiResult<CardDetailDto> = call { api.cardDetail(id) }
    suspend fun decideCard(id: String, approve: Boolean): ApiResult<DecisionResponse> =
        call { api.decideCard(id, DecisionRequest(if (approve) "APPROVE" else "REJECT")) }
    suspend fun pool(): ApiResult<PoolResponse> = call { api.pool() }
    suspend fun addPlatformCard(number: String, holderName: String): ApiResult<PlatformCardResponse> =
        call { api.addPlatformCard(PlatformCardRequest(number.trim(), holderName.trim())) }
    suspend fun collect(slug: String, on: Boolean): ApiResult<CollectResponse> = call { api.collect(CollectRequest(slug, on)) }

    suspend fun settings(): ApiResult<SettingsDto> = call { api.settings() }
    suspend fun setPayments(open: Boolean): ApiResult<SettingsChangeResponse> = call { api.setPayments(OpenRequest(open)) }
    suspend fun setCash(enabled: Boolean): ApiResult<SettingsChangeResponse> = call { api.setCash(EnabledRequest(enabled)) }
    suspend fun setFee(mode: String, percent: Double?, lineSom: Int? = null, lineWaived: Boolean? = null): ApiResult<SettingsChangeResponse> =
        call { api.setFee(FeeRequest(mode, percent, lineSom, lineWaived)) }
    suspend fun setCashMax(maxOrderSom: Long): ApiResult<SettingsChangeResponse> = call { api.setCashMax(CashMaxRequest(maxOrderSom)) }
    suspend fun setTaxiMode(mode: String): ApiResult<SettingsChangeResponse> = call { api.setTaxiMode(ModeRequest(mode)) }
    suspend fun setRanking(enabled: Boolean): ApiResult<SettingsChangeResponse> = call { api.setRanking(EnabledRequest(enabled)) }
    suspend fun ratings(): ApiResult<RatingsDto> = call { api.ratings() }
    suspend fun restaurants(): ApiResult<RestaurantsResponse> = call { api.restaurants() }
    suspend fun setRestaurantActive(id: String, active: Boolean): ApiResult<ActiveResponse> = call { api.setRestaurantActive(id, ActiveRequest(active)) }
    suspend fun pauseRestaurant(id: String, body: RestaurantPauseRequest): ApiResult<RestaurantPauseResponse> = call { api.pauseRestaurant(id, body) }
    suspend fun createRestaurant(name: String, address: String, phone: String): ApiResult<CredentialResponse> =
        call { api.createRestaurant(CreateRestaurantRequest(name.trim(), address.trim(), phone.trim().ifEmpty { null })) }
    suspend fun setRestaurantContact(id: String, address: String, phone: String, phone2: String?): ApiResult<NameResponse> =
        call { api.setRestaurantContact(id, RestaurantContactRequest(address.trim(), phone, phone2)) }
    suspend fun resetPassword(id: String): ApiResult<CredentialResponse> = call { api.resetPassword(id) }
    suspend fun issueFinancePin(id: String): ApiResult<FinancePinResponse> = call { api.issueFinancePin(id) }
    suspend fun linkStaff(id: String, telegramId: String): ApiResult<NameResponse> = call { api.linkStaff(id, StaffRequest(telegramId.trim())) }
    /** [jpeg] is already shrunk by ImagePrep; the server decides the type from the bytes. */
    suspend fun setRestaurantImage(id: String, jpeg: ByteArray): ApiResult<ImageResponse> =
        call { api.setRestaurantImage(id, jpeg.toRequestBody("image/jpeg".toMediaType())) }
    suspend fun removalPlan(id: String): ApiResult<RemovalPlanResponse> = call { api.removalPlan(id) }
    suspend fun removeRestaurant(id: String, expected: String): ApiResult<RemoveResponse> = call { api.removeRestaurant(id, RemoveRequest(expected)) }
    suspend fun tickets(): ApiResult<InboxResponse> = call { api.tickets() }
    suspend fun ticketHistory(cursor: String?, q: String): ApiResult<TicketHistoryResponse> = call { api.ticketHistory(cursor, q.trim().ifEmpty { null }) }
    suspend fun ticket(id: String): ApiResult<ThreadDto> = call { api.ticket(id) }
    suspend fun claimTicket(id: String, key: String): ApiResult<TicketActionResponse> = call { api.claimTicket(id, KeyRequest(key)) }
    suspend fun resolveTicket(id: String, key: String): ApiResult<TicketActionResponse> = call { api.resolveTicket(id, KeyRequest(key)) }
    suspend fun reopenTicket(id: String, key: String): ApiResult<TicketActionResponse> = call { api.reopenTicket(id, KeyRequest(key)) }
    suspend fun reassignTicket(id: String, key: String, target: String): ApiResult<TicketActionResponse> = call { api.reassignTicket(id, ReassignRequest(key, target)) }
    suspend fun replyTicket(id: String, key: String, text: String): ApiResult<TicketActionResponse> = call { api.replyTicket(id, ReplyRequest(key, text.trim())) }
    /** Takes back one of our messages: the customer stops seeing it (repeating it is harmless). */
    suspend fun deleteTicketMessage(id: String, messageId: String): ApiResult<TicketActionResponse> = call { api.deleteTicketMessage(id, messageId) }
    /** Writes to the customer of an order: continues the order's open conversation or starts one. */
    suspend fun orderChat(code: String, key: String, text: String): ApiResult<OrderChatResponse> = call { api.orderChat(code, ReplyRequest(key, text.trim())) }
    suspend fun restaurantChats(kind: String): ApiResult<RestaurantChatsResponse> = call { api.restaurantChats(kind) }
    suspend fun restaurantChat(id: String): ApiResult<RestaurantThreadDto> = call { api.restaurantChat(id) }
    suspend fun replyRestaurant(id: String, key: String, text: String): ApiResult<TicketActionResponse> = call { api.replyRestaurant(id, ReplyRequest(key, text.trim())) }
    suspend fun restaurantCallDone(messageId: String): ApiResult<RestaurantChatSentDto> = call { api.restaurantCallDone(messageId) }
    suspend fun writeToRestaurant(restaurantId: String, key: String, text: String): ApiResult<RestaurantChatSentDto> = call { api.writeToRestaurant(restaurantId, ReplyRequest(key, text.trim())) }
    /** Presses a restaurant / taxi button for them ("Boşqariş"). */
    suspend fun adminOrderAct(code: String, body: AdminActRequest): ApiResult<AdminActResponse> = call { api.adminOrderAct(code, body) }
    /** What a new address would cost; changes nothing. */
    suspend fun previewAddress(code: String, body: PlaceRequest): ApiResult<AddressPriceDto> = call { api.previewAddress(code, body) }
    suspend fun changeAddress(code: String, body: NewAddressRequest): ApiResult<AddressChangedDto> = call { api.changeAddress(code, body) }
    suspend fun taxiProblems(): ApiResult<ProblemsResponse> = call { api.taxiProblems() }
    suspend fun taxiProblem(id: String): ApiResult<ProblemDetailDto> = call { api.taxiProblem(id) }
    suspend fun taxiRecover(id: String, action: String, note: String, companyId: String? = null): ApiResult<RecoverResponse> =
        call { api.taxiRecover(id, RecoverRequest(action, note.trim(), companyId)) }
    suspend fun taxiCompanies(): ApiResult<CompaniesResponse> = call { api.taxiCompanies() }
    suspend fun createTaxiCompany(name: String): ApiResult<TaxiCredentialResponse> = call { api.createTaxiCompany(NameRequest(name.trim())) }
    suspend fun resetTaxiPassword(id: String): ApiResult<TaxiCredentialResponse> = call { api.resetTaxiPassword(id) }
    suspend fun taxiRemovalPlan(id: String): ApiResult<RemovalPlanResponse> = call { api.taxiRemovalPlan(id) }
    suspend fun removeTaxiCompany(id: String, expected: String): ApiResult<RemoveResponse> = call { api.removeTaxiCompany(id, RemoveRequest(expected)) }
    suspend fun refunds(): ApiResult<RefundsResponse> = call { api.refunds() }
    suspend fun refund(id: String): ApiResult<RefundDetailDto> = call { api.refund(id) }
    suspend fun sentRefund(id: String, bankReference: String): ApiResult<OkResponse> = call { api.sentRefund(id, SentRefundRequest(bankReference.trim())) }
    suspend fun confirmRefund(id: String, note: String): ApiResult<OkResponse> = call { api.confirmRefund(id, ConfirmRefundRequest(note.trim())) }
    suspend fun payouts(days: Int): ApiResult<PayoutsResponse> = call { api.payouts(days = days) }
    suspend fun payoutsRange(from: String, to: String): ApiResult<PayoutsResponse> = call { api.payouts(from = from, to = to) }
    suspend fun payoutDay(date: String, restaurantId: String): ApiResult<PayoutDetailDto> = call { api.payoutDay(date, restaurantId) }
    suspend fun markPaid(date: String, restaurantId: String, expectedSom: Long, note: String): ApiResult<PaidResponse> =
        call { api.markPaid(date, restaurantId, PaidRequest(expectedSom, note.trim().ifEmpty { null })) }
    suspend fun setPayoutCard(restaurantId: String, number: String): ApiResult<PayoutCardResponse> = call { api.setPayoutCard(restaurantId, PayoutCardRequest(number)) }
    suspend fun unmarkPaid(date: String, restaurantId: String, note: String): ApiResult<OkResponse> = call { api.unmarkPaid(date, restaurantId, NoteRequest(note.trim())) }
    suspend fun customers(q: String?): ApiResult<CustomersResponse> = call { api.customers(q?.trim()?.ifEmpty { null }) }
    suspend fun customer(id: String): ApiResult<CustomerDetailDto> = call { api.customer(id) }
    suspend fun addStrike(id: String, note: String, orderCode: String? = null): ApiResult<StandingResponse> =
        call { api.addStrike(id, StrikeRequest(note.trim(), orderCode?.trim()?.ifEmpty { null })) }
    suspend fun revokeStrike(id: String, strikeId: String, note: String): ApiResult<StandingResponse> = call { api.revokeStrike(id, strikeId, NoteRequest(note.trim())) }
    suspend fun blockCustomer(id: String, note: String): ApiResult<StandingResponse> = call { api.blockCustomer(id, NoteRequest(note.trim())) }
    suspend fun unblockCustomer(id: String, note: String): ApiResult<StandingResponse> = call { api.unblockCustomer(id, NoteRequest(note.trim())) }
    suspend fun commission(): ApiResult<StatementsResponse> = call { api.commission() }
    suspend fun settle(id: String, count: Int, som: Long, note: String): ApiResult<SettleResponse> = call { api.settle(id, SettleRequest(count, som, note.trim())) }

    suspend fun landmarks(): ApiResult<LandmarksResponse> = call { api.landmarks() }
    suspend fun createLandmark(name: String, kind: String, lat: Double, lng: Double): ApiResult<CreatedResponse> = call { api.createLandmark(CreateLandmarkRequest(name.trim(), kind, lat, lng)) }
    suspend fun updateLandmark(id: String, patch: PatchLandmarkRequest): ApiResult<OkResponse> = call { api.updateLandmark(id, patch) }
    suspend fun setLandmarkActive(id: String, active: Boolean): ApiResult<OkResponse> = call { api.updateLandmark(id, PatchLandmarkRequest(isActive = active)) }
    suspend fun deleteLandmark(id: String): ApiResult<OkResponse> = call { api.deleteLandmark(id) }
    suspend fun promo(): ApiResult<PromoOverviewDto> = call { api.promo() }
    suspend fun createPromotion(restaurantId: String, title: String): ApiResult<CreatedResponse> = call { api.createPromotion(CreatePromoRequest(restaurantId, title.trim())) }
    suspend fun setPromotionActive(id: String, active: Boolean): ApiResult<OkResponse> = call { api.updatePromotion(id, PatchPromoRequest(isActive = active)) }
    suspend fun setPromotionDishes(id: String, productIds: List<String>): ApiResult<OkResponse> = call { api.updatePromotion(id, PatchPromoRequest(productIds = productIds)) }
    /** 0 removes the cap. */
    suspend fun setPromotionCap(id: String, cap: Int): ApiResult<OkResponse> = call { api.updatePromotion(id, PatchPromoRequest(maxFreePerOrder = cap)) }
    suspend fun deletePromotion(id: String): ApiResult<OkResponse> = call { api.deletePromotion(id) }
    suspend fun createSlide(title: String, restaurantId: String?, promotionId: String?): ApiResult<CreatedResponse> =
        call { api.createSlide(CreateSlideRequest(title.trim(), restaurantId, promotionId)) }
    suspend fun setSlideActive(id: String, active: Boolean): ApiResult<OkResponse> = call { api.updateSlide(id, PatchSlideRequest(isActive = active)) }
    suspend fun setSlidePosition(id: String, position: Int): ApiResult<OkResponse> = call { api.updateSlide(id, PatchSlideRequest(position = position)) }
    suspend fun deleteSlide(id: String): ApiResult<OkResponse> = call { api.deleteSlide(id) }
    /** [jpeg] is already shrunk by ImagePrep (<= 900 KB); the server decides the type from the bytes. */
    suspend fun setSlideImage(id: String, jpeg: ByteArray): ApiResult<ImageResponse> = call { api.setSlideImage(id, jpeg.toRequestBody("image/jpeg".toMediaType())) }
    suspend fun setSlideLook(id: String, look: PatchSlideRequest): ApiResult<OkResponse> = call { api.updateSlide(id, look) }
    suspend fun slideDishes(id: String): ApiResult<SlideDishesResponse> = call { api.slideDishes(id) }
    /** [webp] keeps its transparency (ImagePrep.prepareCutout); the server refuses a picture with a solid ground. */
    suspend fun setSlideCutout(id: String, webp: ByteArray): ApiResult<ImageResponse> = call { api.setSlideCutout(id, webp.toRequestBody("image/webp".toMediaType())) }
    /** The slide's picture for the administrator's own preview; null when it cannot be read. Blocking body read: runs on the caller's dispatcher. */
    suspend fun slideImage(id: String): ByteArray? = when (val r = call { api.slideImage(id) }) {
        is ApiResult.Ok -> try { r.data.bytes() } catch (e: IOException) { null }
        else -> null
    }

    // ---- DS Kuryer K1 ----
    suspend fun couriers(): ApiResult<CouriersResponse> = call { api.couriers() }
    suspend fun createCourier(
        name: String, phone: String, transport: String, cashLimitSom: Long?,
        vehicleModel: String? = null, vehicleColor: String? = null, vehiclePlate: String? = null,
    ): ApiResult<CourierCredentialResponse> =
        call {
            api.createCourier(
                CreateCourierRequest(
                    name.trim(), phone.trim(), transport, cashLimitSom,
                    vehicleModel?.trim()?.ifBlank { null },
                    vehicleColor?.trim()?.ifBlank { null },
                    vehiclePlate?.trim()?.ifBlank { null }?.uppercase(),
                ),
            )
        }
    /** Only the given fields change. [clearCashLimit] = back to the default limit from the settings. */
    suspend fun updateCourier(
        id: String, name: String? = null, transport: String? = null, cashLimitSom: Long? = null, clearCashLimit: Boolean = false, isActive: Boolean? = null,
        vehicleModel: String? = null, clearVehicleModel: Boolean = false,
        vehicleColor: String? = null, clearVehicleColor: Boolean = false,
        vehiclePlate: String? = null, clearVehiclePlate: Boolean = false,
    ): ApiResult<CourierResponse> {
        val body = linkedMapOf<String, Any?>()
        name?.let { body["name"] = it.trim() }
        transport?.let { body["transport"] = it }
        if (clearCashLimit) body["cashLimitSom"] = null else cashLimitSom?.let { body["cashLimitSom"] = it }
        if (clearVehicleModel) body["vehicleModel"] = null else vehicleModel?.let { body["vehicleModel"] = it.trim() }
        if (clearVehicleColor) body["vehicleColor"] = null else vehicleColor?.let { body["vehicleColor"] = it.trim() }
        if (clearVehiclePlate) body["vehiclePlate"] = null else vehiclePlate?.let { body["vehiclePlate"] = it.trim().uppercase() }
        isActive?.let { body["isActive"] = it }
        return call { api.updateCourier(id, json(body)) }
    }
    suspend fun setCourierPhoto(id: String, kind: String, jpeg: ByteArray): ApiResult<CourierPhotoResponse> =
        call { api.setCourierPhoto(id, kind, jpeg.toRequestBody("image/jpeg".toMediaType())) }
    suspend fun resetCourierPassword(id: String): ApiResult<CourierCredentialResponse> = call { api.resetCourierPassword(id) }

    suspend fun zoneBoard(): ApiResult<ZoneBoardResponse> = call { api.zoneBoard() }
    /** [pointsJson] is the editor page's [[lat, lng], ...] exactly as drawn (snapped corners must keep their exact numbers). */
    suspend fun createZone(name: String, points: List<List<Double>>): ApiResult<ZoneResponse> =
        call { api.createZone(json(mapOf("name" to name.trim(), "points" to points))) }
    suspend fun updateZone(id: String, name: String? = null, points: List<List<Double>>? = null, isActive: Boolean? = null): ApiResult<ZoneResponse> {
        val body = linkedMapOf<String, Any?>()
        name?.let { body["name"] = it.trim() }
        points?.let { body["points"] = it }
        isActive?.let { body["isActive"] = it }
        return call { api.updateZone(id, json(body)) }
    }
    suspend fun surge(): ApiResult<SurgeResponse> = call { api.surge() }
    /** null switches it off. */
    suspend fun setSurge(choice: SurgeChoice?): ApiResult<SurgeResponse> = call { api.setSurge(json(mapOf("surge" to choice))) }
    suspend fun kmTariff(): ApiResult<KmTariffResponse> = call { api.kmTariff() }
    suspend fun setKmTariff(patch: KmTariffPatch): ApiResult<KmTariffResponse> = call { api.setKmTariff(patch) }
    suspend fun courierQuote(restaurantId: String, lat: Double, lng: Double): ApiResult<CourierQuoteResponse> = call { api.courierQuote(restaurantId, lat, lng) }
    suspend fun restaurantPoints(): ApiResult<RestaurantPointsResponse> = call { api.restaurantPoints() }
    /** null clears the point (the restaurant then gets no courier price). */
    suspend fun setRestaurantPoint(id: String, lat: Double?, lng: Double?): ApiResult<RestaurantPointResponse> =
        call { api.setRestaurantPoint(id, json(if (lat != null && lng != null) linkedMapOf("lat" to lat, "lng" to lng) else null)) }
    suspend fun courierSettings(): ApiResult<CourierSettingsResponse> = call { api.courierSettings() }
    suspend fun setCourierSettings(patch: CourierSettingsPatch): ApiResult<CourierSettingsResponse> = call { api.setCourierSettings(patch) }
    suspend fun courierMoney(): ApiResult<CourierMoneyResponse> = call { api.courierMoney() }
    suspend fun courierHandover(id: String, amountSom: Long, note: String?): ApiResult<CourierHandoverResponse> =
        call { api.courierHandover(id, CourierHandoverRequest(amountSom, note?.trim()?.ifEmpty { null })) }
    suspend fun courierPayout(id: String, expectedSom: Long, note: String?): ApiResult<CourierPayoutResponse> =
        call { api.courierPayout(id, CourierPayoutRequest(expectedSom, note?.trim()?.ifEmpty { null })) }
    suspend fun settleTaxiFallback(id: String, actualTaxiSom: Long, note: String?): ApiResult<CourierTaxiFallbackSettleResponse> =
        call { api.settleTaxiFallback(id, CourierTaxiFallbackSettleRequest(actualTaxiSom, note?.trim()?.ifEmpty { null })) }
    suspend fun switchAllRestaurantsToPlatformCards(): ApiResult<BulkPlatformCardsResponse> =
        call { api.switchPlatformCards(json(emptyMap<String, Any>())) }
    suspend fun courierDeliveries(): ApiResult<CourierDeliveriesResponse> = call { api.courierDeliveries() }
    suspend fun assignCourierDelivery(deliveryId: String, courierId: String): ApiResult<CourierAssignResponse> =
        call { api.assignCourierDelivery(deliveryId, CourierAssignRequest(courierId)) }
    // K8: lost courier, warnings (strikes), blocks and delivery statistics.
    suspend fun markCourierLost(deliveryId: String, redispatch: Boolean, debtSom: Long?, note: String?): ApiResult<MarkLostResponse> =
        call { api.markCourierLost(deliveryId, json(MarkLostRequest(redispatch, debtSom, note?.trim()?.ifEmpty { null }))) }
    suspend fun courierStats(days: Int): ApiResult<CourierStatsResponse> = call { api.courierStats(days) }
    suspend fun courierBoard(): ApiResult<CourierBoardResponse> = call { api.courierBoard() }
    suspend fun courierStrikes(courierId: String): ApiResult<CourierStrikesResponse> = call { api.courierStrikes(courierId) }
    suspend fun addCourierStrike(courierId: String, kind: String, note: String?): ApiResult<AddStrikeResponse> =
        call { api.addCourierStrike(courierId, AddStrikeRequest(kind, null, note?.trim()?.ifEmpty { null })) }
    suspend fun revokeCourierStrike(strikeId: String): ApiResult<ChangedFlagResponse> = call { api.revokeCourierStrike(strikeId) }
    suspend fun unblockCourier(courierId: String): ApiResult<ChangedFlagResponse> = call { api.unblockCourier(courierId) }
    suspend fun createCourierTestOrder(
        paymentMethod: String,
        restaurantId: String?,
        totalSom: Long?,
        deliveryFeeSom: Long?,
        courierId: String?,
    ): ApiResult<CreateCourierTestOrderResponse> = call {
        api.createCourierTestOrder(CreateCourierTestOrderRequest(paymentMethod, restaurantId, totalSom, deliveryFeeSom, courierId))
    }
}
