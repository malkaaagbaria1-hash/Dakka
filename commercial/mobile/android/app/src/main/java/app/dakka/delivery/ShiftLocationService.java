package app.dakka.delivery;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.IBinder;
import android.os.Looper;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Foreground service that posts the courier location every ~15 s while a shift is active. */
public class ShiftLocationService extends Service implements LocationListener {
    private static final String CHANNEL = "dakka_shift";
    private LocationManager manager;
    private long lastSent = 0;

    static void clear(Context ctx) {
        ctx.getSharedPreferences(ShiftLocationPlugin.PREFS, Context.MODE_PRIVATE).edit().clear().apply();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences p = getSharedPreferences(ShiftLocationPlugin.PREFS, MODE_PRIVATE);
        boolean he = !"en".equals(p.getString("lang", "he"));
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CHANNEL, he ? "משמרת פעילה" : "Active shift", NotificationManager.IMPORTANCE_LOW));
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        Notification n = builder
            .setContentTitle(he ? "דקה · משמרת פעילה" : "Dakka · Shift active")
            .setContentText(he ? "המיקום משותף עם חברת המשלוחים עד סיום המשמרת" : "Location is shared with your delivery company until the shift ends")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation).setOngoing(true).build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(1, n);
            manager = (LocationManager) getSystemService(LOCATION_SERVICE);
            if (p.getString("token", null) == null || manager == null) {
                stopSelf(); return START_NOT_STICKY;
            }
            boolean listening = false;
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (!manager.getAllProviders().contains(provider)) continue;
                manager.requestLocationUpdates(provider, 15000, 0, this, Looper.getMainLooper());
                listening = true;
            }
            if (!listening) { clear(this); stopSelf(); return START_NOT_STICKY; }
        } catch (SecurityException | IllegalArgumentException | IllegalStateException e) {
            clear(this); stopSelf(); return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onLocationChanged(Location loc) {
        long now = System.currentTimeMillis();
        if (now - lastSent < 15000 || !loc.hasAccuracy()
            || !ShiftRequest.freshFix(now, loc.getTime(), loc.getAccuracy())) return;
        lastSent = now;
        SharedPreferences p = getSharedPreferences(ShiftLocationPlugin.PREFS, MODE_PRIVATE);
        String endpoint = p.getString("endpoint", null), token = p.getString("token", null), shift = p.getString("shift", null);
        if (endpoint == null || token == null || shift == null) { stopSelf(); return; }
        String body = String.format(Locale.US, "{\"action\":\"gps\",\"shift\":\"%s\",\"at\":%d,\"location\":[%.6f,%.6f]}",
            shift.replaceAll("[^\\w-]", ""), loc.getTime(), loc.getLatitude(), loc.getLongitude());
        new Thread(() -> {
            try {
                if (!token.equals(p.getString("token", null))) return;
                HttpURLConnection c = (HttpURLConnection) new URL(endpoint).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setRequestMethod("POST"); c.setDoOutput(true); c.setConnectTimeout(10000); c.setReadTimeout(10000);
                c.setRequestProperty("Content-Type", "application/json");
                c.setRequestProperty("Authorization", token);
                try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
                int code = c.getResponseCode();
                c.disconnect();
                if (code == 401 || code == 403) new android.os.Handler(Looper.getMainLooper()).post(() -> {
                    if (token.equals(p.getString("token", null))) { clear(this); stopSelf(); }
                });
            } catch (Exception ignored) { }
        }).start();
    }

    @Override
    public void onDestroy() {
        if (manager != null) manager.removeUpdates(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
