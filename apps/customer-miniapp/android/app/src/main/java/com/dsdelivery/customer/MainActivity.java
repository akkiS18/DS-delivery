package com.dsdelivery.customer;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SecureStorePlugin.class); // must run before super.onCreate
        registerPlugin(OrderPushPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
