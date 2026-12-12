package com.dsdelivery.courier.data

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.dsdelivery.courier.ui.AppLang
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class CourierAccount(val id: String, val name: String, val phone: String, val transport: String)

/** Encrypted session store for the bearer token and the "Işdaman" duty toggle. */
class SessionStore(private val context: Context) {

    private val prefs: SharedPreferences = createPrefs()

    private val _account = MutableStateFlow(load())
    val account: StateFlow<CourierAccount?> = _account.asStateFlow()

    private val _duty = MutableStateFlow(prefs.getBoolean(KEY_DUTY, true))
    val duty: StateFlow<Boolean> = _duty.asStateFlow()

    private val _lang = MutableStateFlow(AppLang.fromCode(prefs.getString(KEY_LANG, null)))
    val lang: StateFlow<AppLang> = _lang.asStateFlow()

    val token: String? get() = prefs.getString(KEY_TOKEN, null)
    val isLoggedIn: Boolean get() = _account.value != null && !token.isNullOrBlank()
    val hasActiveDelivery: Boolean get() = prefs.getBoolean(KEY_HAS_ACTIVE, false)

    private fun createPrefs(): SharedPreferences = try {
        val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
            context,
            "ds_courier_secure_session",
            key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    } catch (e: Exception) {
        Log.e(TAG, "Encrypted prefs fallback", e)
        context.getSharedPreferences("ds_courier_private_session", Context.MODE_PRIVATE)
    }

    private fun load(): CourierAccount? {
        val token = prefs.getString(KEY_TOKEN, null)
        val id = prefs.getString(KEY_ID, null)
        val name = prefs.getString(KEY_NAME, null)
        val phone = prefs.getString(KEY_PHONE, null)
        val transport = prefs.getString(KEY_TRANSPORT, null)
        return if (!token.isNullOrBlank() && !id.isNullOrBlank() && !name.isNullOrBlank() && !phone.isNullOrBlank() && !transport.isNullOrBlank()) {
            CourierAccount(id, name, phone, transport)
        } else null
    }

    fun save(token: String, courier: CourierDto) {
        prefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_ID, courier.id)
            .putString(KEY_NAME, courier.name)
            .putString(KEY_PHONE, courier.phone)
            .putString(KEY_TRANSPORT, courier.transport)
            .apply()
        _account.value = CourierAccount(courier.id, courier.name, courier.phone, courier.transport)
    }

    fun clear() {
        prefs.edit()
            .remove(KEY_TOKEN)
            .remove(KEY_ID)
            .remove(KEY_NAME)
            .remove(KEY_PHONE)
            .remove(KEY_TRANSPORT)
            .remove(KEY_HAS_ACTIVE)
            .apply()
        _account.value = null
    }

    fun setHasActiveDelivery(active: Boolean) {
        if (prefs.getBoolean(KEY_HAS_ACTIVE, false) != active) {
            prefs.edit().putBoolean(KEY_HAS_ACTIVE, active).apply()
        }
    }

    fun setDuty(on: Boolean) {
        prefs.edit().putBoolean(KEY_DUTY, on).apply()
        _duty.value = on
    }

    fun setLang(lang: AppLang) {
        prefs.edit().putString(KEY_LANG, lang.code).apply()
        _lang.value = lang
    }

    private companion object {
        const val TAG = "CourierSession"
        const val KEY_TOKEN = "token"
        const val KEY_ID = "courier_id"
        const val KEY_NAME = "courier_name"
        const val KEY_PHONE = "courier_phone"
        const val KEY_TRANSPORT = "courier_transport"
        const val KEY_DUTY = "duty"
        const val KEY_LANG = "app_lang"
        const val KEY_HAS_ACTIVE = "has_active_delivery"
    }
}
