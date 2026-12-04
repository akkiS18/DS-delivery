# Retrofit
-dontwarn retrofit2.**
-keep class retrofit2.** { *; }
-keepattributes Signature
-keepattributes Exceptions

# Gson
-keepattributes *Annotation*
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}
-keep class com.dsdelivery.admin.data.** { *; }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**

# DS Kuryer K1: the zone editor page calls these from JavaScript
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
