package com.dsdelivery.restaurant.data.api

import com.dsdelivery.restaurant.BuildConfig
import com.dsdelivery.restaurant.data.auth.SessionManager
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit

class ApiClient(
    private val apiConfig: ApiConfig,
    private val sessionManager: SessionManager
) {

    // Never log bodies (login password, bearer token, finance data); headers are limited to
    // debug builds and the Authorization header is always redacted.
    private val loggingInterceptor = HttpLoggingInterceptor().apply {
        level = if (BuildConfig.DEBUG) {
            HttpLoggingInterceptor.Level.BASIC
        } else {
            HttpLoggingInterceptor.Level.NONE
        }
        redactHeader("Authorization")
    }

    private val authInterceptor = AuthInterceptor(sessionManager)

    @Volatile
    private var okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .addInterceptor(authInterceptor)
        .addInterceptor(loggingInterceptor)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        // HTTP/2 health check: a connection whose network died is found in about 10 s instead of swallowing every request until its timeout.
        .pingInterval(10, TimeUnit.SECONDS)
        .build()

    /**
     * The internet came back or changed: later requests open new connections instead of waiting on the dead ones of the old network.
     * Requests already sent (for example "Qabul qilish") are not cancelled; they finish or time out on their own.
     */
    fun dropConnections() {
        synchronized(this) {
            val old = okHttpClient.connectionPool
            okHttpClient = okHttpClient.newBuilder().connectionPool(ConnectionPool()).build()
            cachedService = null
            old.evictAll()
        }
    }

    @Volatile
    private var cachedBaseUrl: String? = null

    @Volatile
    private var cachedService: RestaurantApiService? = null

    /** A server-relative path (a dish photo) as an address Coil can load; absolute links (older, external photos) are left alone. */
    fun absoluteUrl(path: String?): String? = when {
        path.isNullOrBlank() -> null
        path.startsWith("http://") || path.startsWith("https://") -> path
        else -> apiConfig.baseUrl.trimEnd('/') + "/" + path.trimStart('/')
    }

    val service: RestaurantApiService
        get() {
            val currentUrl = apiConfig.baseUrl
            val localService = cachedService
            if (localService != null && cachedBaseUrl == currentUrl) {
                return localService
            }
            return synchronized(this) {
                if (cachedService != null && cachedBaseUrl == currentUrl) {
                    cachedService!!
                } else {
                    val newService = createService(currentUrl)
                    cachedBaseUrl = currentUrl
                    cachedService = newService
                    newService
                }
            }
        }

    private fun createService(baseUrl: String): RestaurantApiService {
        val retrofit = Retrofit.Builder()
            .baseUrl(baseUrl)
            .client(okHttpClient)
            .addConverterFactory(GsonConverterFactory.create())
            .build()
        return retrofit.create(RestaurantApiService::class.java)
    }
}
