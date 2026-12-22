package com.dsdelivery.customer;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * "Food is ready", "the courier is here" and "a dish of your order ran out". The push carries only the event, the order and the restaurant; the words are chosen here in the
 * language of the app. A renewed token needs nothing: the web layer sends the current one on every start.
 */
public class DsMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL = "order_news";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> d = message.getData();
        String order = d.get("orderId");
        String[] text = text(d.get("type"), d.get("mode"), d.get("restaurant") == null ? "" : d.get("restaurant"), d.get("dish"), lang());
        if (order == null || text == null) return;
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        ensureChannel();

        Intent open = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(OrderPushPlugin.EXTRA_ORDER, order);
        PendingIntent tap = PendingIntent.getActivity(this, order.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder n = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_ds)
                .setColor(0xFF087F5B)
                .setContentTitle(text[0])
                .setContentText(text[1])
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text[1]))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_STATUS)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(tap);
        // One notification per order: "the courier is here" replaces "food is ready" and sounds again.
        NotificationManagerCompat.from(this).notify(order, 1, n.build());
    }

    private String lang() {
        return getSharedPreferences(OrderPushPlugin.PREFS, Context.MODE_PRIVATE).getString(OrderPushPlugin.KEY_LANG, "uz");
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        String l = lang();
        NotificationChannel c = new NotificationChannel(CHANNEL, pick(l, "Buyurtma xabarlari", "Буюртма хабарлари", "Новости заказа"), NotificationManager.IMPORTANCE_HIGH);
        getSystemService(NotificationManager.class).createNotificationChannel(c);
    }

    private static String pick(String lang, String uz, String cyr, String ru) {
        return "ru".equals(lang) ? ru : "uz-Cyrl".equals(lang) ? cyr : uz;
    }

    /** {title, body}, or null for an event this version does not know. */
    static String[] text(String type, String mode, String r, String dish, String l) {
        if ("DISH_GONE".equals(type)) {
            String d = dish == null || dish.isEmpty() ? pick(l, "Bitta taom", "Битта таом", "Блюдо") : dish;
            return new String[] {
                    pick(l, d + " tugab qolibdi", d + " тугаб қолибди", "Закончилось: " + d),
                    pick(l, r + ": buyurtmani o‘zgartirasizmi yoki bekor qilasizmi? Javobingizni kutyapmiz.", r + ": буюртмани ўзгартирасизми ёки бекор қиласизми? Жавобингизни кутяпмиз.", r + ": изменить заказ или отменить? Ждём вашего ответа.") };
        }
        if ("COURIER_ARRIVED".equals(type)) {
            return new String[] {
                    pick(l, "Kuryer yetib keldi", "Курьер етиб келди", "Курьер на месте"),
                    pick(l, r + " buyurtmangiz eshik oldida. Chiqib oling.", r + " буюртмангиз эшик олдида. Чиқиб олинг.", "Ваш заказ из " + r + " у двери. Выходите забрать.") };
        }
        if (!"ORDER_READY".equals(type)) return null;
        String title = pick(l, "Taomingiz tayyor", "Таомингиз тайёр", "Ваш заказ готов");
        if ("PICKUP".equals(mode)) {
            return new String[] { title, pick(l, r + " restoranidan olib keting.", r + " ресторанидан олиб кетинг.", "Заберите его в ресторане " + r + ".") };
        }
        if ("SELF".equals(mode)) {
            return new String[] { title, pick(l, r + " uni o‘zi olib boradi.", r + " уни ўзи олиб боради.", r + " доставит его сам.") };
        }
        return new String[] { title, pick(l, r + " buyurtmani tayyorladi. Kuryer olib boradi.", r + " буюртмани тайёрлади. Курьер олиб боради.", r + " приготовил заказ. Его привезёт курьер.") };
    }
}
