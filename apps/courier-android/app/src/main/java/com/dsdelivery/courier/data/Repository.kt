package com.dsdelivery.courier.data

import com.dsdelivery.courier.BuildConfig
import com.google.gson.Gson
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import java.io.IOException
import java.util.concurrent.TimeUnit

interface CourierApi {
    @POST("api/v1/courier/auth/login") suspend fun login(@Body body: LoginRequest): Response<LoginResponse>
    @POST("api/v1/courier/auth/logout") suspend fun logout(): Response<Unit>
    @GET("api/v1/courier/state") suspend fun state(): Response<CourierStateResponse>
    @GET("api/v1/courier/landmarks") suspend fun landmarks(): Response<LandmarksResponse>
    @POST("api/v1/courier/duty") suspend fun duty(@Body body: DutyRequest): Response<DutyResponse>
    @POST("api/v1/courier/location") suspend fun location(@Body body: LocationRequest): Response<DutyResponse>
    @POST("api/v1/courier/track") suspend fun track(@Body body: TrackRequest): Response<TrackResponse>
    @POST("api/v1/courier/offers/{id}/accept") suspend fun acceptOffer(@Path("id") id: String, @Body body: OptionalLocationRequest): Response<Unit>
    @POST("api/v1/courier/offers/{id}/decline") suspend fun declineOffer(@Path("id") id: String): Response<Unit>
    @POST("api/v1/courier/deliveries/{id}/picked-up") suspend fun pickedUp(@Path("id") id: String, @Body body: OptionalLocationRequest): Response<Unit>
    @POST("api/v1/courier/deliveries/{id}/arrived") suspend fun arrived(@Path("id") id: String, @Body body: LocationRequest): Response<Unit>
    @POST("api/v1/courier/deliveries/{id}/delivered") suspend fun delivered(@Path("id") id: String, @Body body: LocationRequest): Response<Unit>
    @POST("api/v1/courier/deliveries/{id}/address/preview") suspend fun previewAddress(@Path("id") id: String, @Body body: PlaceRequest): Response<AddressPriceDto>
    @POST("api/v1/courier/deliveries/{id}/address") suspend fun changeAddress(@Path("id") id: String, @Body body: NewAddressRequest): Response<Unit>
    @POST("api/v1/courier/deliveries/{id}/no-show") suspend fun noShow(@Path("id") id: String, @Body body: LocationRequest): Response<Unit>
}

sealed interface ApiResult<out T> {
    data class Ok<T>(val data: T) : ApiResult<T>
    data object Unauthorized : ApiResult<Nothing>
    data class Locked(val retryAfterSeconds: Int) : ApiResult<Nothing>
    data class Failed(
        val code: Int,
        val error: String?,
        val message: String?,
        val remainingSeconds: Int? = null,
        val distanceM: Int? = null,
        val blockedUntil: String? = null,
    ) : ApiResult<Nothing>
    data object Offline : ApiResult<Nothing>
}

class Repository(private val session: SessionStore) {

    private val gson = Gson()

    private val auth = Interceptor { chain ->
        val token = session.token
        val req = if (!token.isNullOrBlank() && !chain.request().url.encodedPath.endsWith("/auth/login")) {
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

    private val api: CourierApi = Retrofit.Builder()
        .baseUrl(BuildConfig.API_BASE_URL.trimEnd('/') + "/")
        .client(http)
        .addConverterFactory(GsonConverterFactory.create(gson))
        .build()
        .create(CourierApi::class.java)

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
                else ApiResult.Failed(r.code(), body?.error, body?.message, body?.remainingSeconds, body?.distanceM, body?.blockedUntil)
            }
        }
    } catch (_: IOException) {
        ApiResult.Offline
    } catch (_: RuntimeException) {
        ApiResult.Failed(0, null, null)
    }

    suspend fun login(phone: String, password: String): ApiResult<LoginResponse> {
        val r = call { api.login(LoginRequest(phone.trim(), password)) }
        return if (r is ApiResult.Unauthorized) ApiResult.Failed(401, "INVALID_CREDENTIALS", null) else r
    }

    suspend fun logout(): ApiResult<Unit> = call { api.logout() }
    suspend fun state(): ApiResult<CourierStateResponse> = call { api.state() }
    suspend fun landmarks(): ApiResult<LandmarksResponse> = call { api.landmarks() }
    suspend fun duty(online: Boolean, lat: Double? = null, lng: Double? = null): ApiResult<DutyResponse> = call { api.duty(DutyRequest(online, lat, lng)) }
    suspend fun location(lat: Double, lng: Double, heading: Float? = null, mock: Boolean = false): ApiResult<DutyResponse> =
        call { api.location(LocationRequest(lat, lng, heading, mock.orNull())) }
    suspend fun track(points: List<TrackPointDto>): ApiResult<TrackResponse> = call { api.track(TrackRequest(points)) }
    suspend fun acceptOffer(id: String, lat: Double?, lng: Double?): ApiResult<Unit> = call { api.acceptOffer(id, OptionalLocationRequest(lat, lng)) }
    suspend fun declineOffer(id: String): ApiResult<Unit> = call { api.declineOffer(id) }
    suspend fun pickedUp(id: String, lat: Double?, lng: Double?, mock: Boolean = false, code: String? = null): ApiResult<Unit> =
        call { api.pickedUp(id, OptionalLocationRequest(lat, lng, mock.orNull(), code)) }
    suspend fun arrived(id: String, lat: Double, lng: Double, mock: Boolean = false): ApiResult<Unit> =
        call { api.arrived(id, LocationRequest(lat, lng, mock = mock.orNull())) }
    suspend fun delivered(id: String, lat: Double, lng: Double, mock: Boolean = false): ApiResult<Unit> =
        call { api.delivered(id, LocationRequest(lat, lng, mock = mock.orNull())) }
    suspend fun previewAddress(id: String, lat: Double, lng: Double): ApiResult<AddressPriceDto> = call { api.previewAddress(id, PlaceRequest(lat, lng)) }
    suspend fun changeAddress(id: String, lat: Double, lng: Double, expectedSom: Int, note: String?): ApiResult<Unit> =
        call { api.changeAddress(id, NewAddressRequest(lat, lng, expectedSom, note)) }
    suspend fun noShow(id: String, lat: Double, lng: Double, mock: Boolean = false): ApiResult<Unit> =
        call { api.noShow(id, LocationRequest(lat, lng, mock = mock.orNull())) }

    /** Sends `mock` only when true, so an honest phone's requests look exactly like before K8. */
    private fun Boolean.orNull(): Boolean? = if (this) true else null
}
