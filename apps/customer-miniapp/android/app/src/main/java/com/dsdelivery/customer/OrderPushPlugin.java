package com.dsdelivery.customer;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

/**
 * Order news as Android notifications. The web layer asks for the permission after an order, sends the token to our server and opens the order
 * a tapped notification belongs to. A build without google-services.json (or a phone without Google services) answers "no token" and stays quiet.
 */
@CapacitorPlugin(name = "OrderPush", permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class OrderPushPlugin extends Plugin {
    static final String PREFS = "ds_order_push";
    static final String KEY_LANG = "lang";
    static final String EXTRA_ORDER = "ds_order_id";

    /** The order of the notification that opened the app, until the web layer takes it. */
    private String openedOrder;

    @Override
    public void load() {
        openedOrder = orderOf(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String id = orderOf(intent);
        if (id == null) return;
        JSObject data = new JSObject();
        data.put("orderId", id);
        notifyListeners("openOrder", data, true);
    }

    private static String orderOf(Intent intent) {
        if (intent == null) return null;
        String id = intent.getStringExtra(EXTRA_ORDER);
        intent.removeExtra(EXTRA_ORDER); // a rotation or a return to the app must not open the order again
        return id != null && id.matches("[A-Za-z0-9_-]{1,64}") ? id : null;
    }

    @PluginMethod
    public void takeOpenedOrder(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("orderId", openedOrder == null ? JSObject.NULL : openedOrder);
        openedOrder = null;
        call.resolve(ret);
    }

    /** The language the notifications are written in (the server sends no text). */
    @PluginMethod
    public void setLanguage(PluginCall call) {
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LANG, call.getString("lang", "uz")).apply();
        call.resolve();
    }

    /** ask=true shows Android's own question once it is allowed to; the answer is whether notifications are on now. */
    @PluginMethod
    public void enable(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) { finish(call, false, false, null); return; } // built without google-services.json
        boolean ask = Boolean.TRUE.equals(call.getBoolean("ask", false));
        if (ask && Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onPermission");
            return;
        }
        answer(call);
    }

    @PermissionCallback
    private void onPermission(PluginCall call) {
        answer(call);
    }

    private void answer(PluginCall call) {
        boolean on = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (!on) { finish(call, true, false, null); return; }
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> finish(call, true, true, task.isSuccessful() ? task.getResult() : null));
        } catch (RuntimeException e) {
            finish(call, true, true, null);
        }
    }

    private static void finish(PluginCall call, boolean supported, boolean on, String token) {
        JSObject ret = new JSObject();
        ret.put("supported", supported);
        ret.put("on", on);
        ret.put("token", token == null ? JSObject.NULL : token);
        call.resolve(ret);
    }
}
