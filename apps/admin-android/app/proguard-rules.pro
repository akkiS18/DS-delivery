# Retrofit & Coroutines
-dontwarn retrofit2.**
-keep class retrofit2.** { *; }
-keepclasseswithmembers class * {
    @retrofit2.http.* <methods>;
}
-keepattributes Signature
-keepattributes Exceptions
-dontwarn kotlinx.coroutines.**
-keepclassmembers class kotlinx.coroutines.** { *; }

# Gson (API DTOs and Zone Editor JS bridge result)
-keepattributes *Annotation*,EnclosingMethod
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}
-keep class com.google.gson.reflect.TypeToken { *; }
-keep class * extends com.google.gson.reflect.TypeToken
-keep class com.dsdelivery.admin.data.** { *; }
-keep class com.dsdelivery.admin.ui.EditorResult { *; }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**

# EncryptedSharedPreferences / Tink
-dontwarn com.google.crypto.tink.**

# DS Kuryer K1: map & zone editor pages call these from JavaScript
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
