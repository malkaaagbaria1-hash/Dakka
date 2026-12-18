package app.dakka.delivery;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Background courier location during a shift (same contract as the iOS plugin): start / stop / status. */
@CapacitorPlugin(name = "ShiftLocation", permissions = {
    @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION })
})
public class ShiftLocationPlugin extends Plugin {
    static final String PREFS = "dakka_shift_location";

    // Avoid starting Google's resolution dialog on AOSP devices.
    @PluginMethod
    public void systemFixIfNeeded(PluginCall call) {
        try {
            if (getContext().getPackageManager().getApplicationInfo("com.google.android.gms", 0).enabled) {
                JSObject result = new JSObject();
                result.put("required", false);
                call.resolve(result);
                return;
            }
        } catch (android.content.pm.PackageManager.NameNotFoundException absent) {
            // Use Android's GPS provider below.
        }
        if (getPermissionState("location") == PermissionState.GRANTED) foregroundFix(call);
        else requestPermissionForAlias("location", call, "afterFixPermission");
    }

    @PermissionCallback
    private void afterFixPermission(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) foregroundFix(call);
        else call.reject("locationPermission");
    }

    // One foreground fix on devices without working Google Play Services.
    // No persisted tracking state, service, permission request or network write.
    private final Handler main = new Handler(Looper.getMainLooper());
    private Fix pending;

    private final class Fix implements LocationListener, Runnable {
        final LocationManager manager;
        final PluginCall call;
        Fix(LocationManager manager, PluginCall call) {
            this.manager = manager;
            this.call = call;
        }
        void finish(Location location) {
            if (pending != this) return;
            pending = null;
            main.removeCallbacks(this);
            try { manager.removeUpdates(this); } catch (SecurityException ignored) {}
            if (location == null || getPermissionState("location") != PermissionState.GRANTED) {
                call.reject("locationPermission");
                return;
            }
            JSObject result = new JSObject();
            result.put("latitude", location.getLatitude());
            result.put("longitude", location.getLongitude());
            result.put("accuracy", location.getAccuracy());
            result.put("timestamp", location.getTime());
            call.resolve(result);
        }
        @Override public void run() { finish(null); }
        @Override public void onLocationChanged(Location loc) {
            if (loc.hasAccuracy() && ShiftRequest.freshFix(System.currentTimeMillis(), loc.getTime(), loc.getAccuracy())) finish(loc);
        }
        @Override public void onProviderDisabled(String provider) { finish(null); }
        @Override public void onProviderEnabled(String provider) {}
        @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    }

    @PluginMethod
    public void foregroundFix(PluginCall call) {
        main.post(() -> {
            LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (manager == null) { call.reject("locationPermission","NO_MANAGER"); return; }
            if (pending != null) { call.reject("locationPermission","BUSY"); return; }
            if (getActivity() == null || !getActivity().getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) {
                call.reject("locationPermission","NOT_FOREGROUND");
                return;
            }
            if (getPermissionState("location") != PermissionState.GRANTED) {
                call.reject("locationPermission");
                return;
            }
            Fix fix = new Fix(manager, call);
            pending = fix;
            try {
                if (!manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) { fix.finish(null); return; }
                main.postDelayed(fix, 15000);
                manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 0L, 0f, fix, Looper.getMainLooper());
            } catch (SecurityException | IllegalArgumentException e) { fix.finish(null); }
        });
    }

    @Override protected void handleOnPause() {
        if (pending != null) pending.finish(null);
        super.handleOnPause();
    }

    @PluginMethod
    public void start(PluginCall call) {
        String origin = call.getString("origin"), token = call.getString("token"), shift = call.getString("shift");
        if (!ShiftRequest.valid(origin, token, shift)) {
            call.reject("Invalid arguments");
            return;
        }
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "afterPermission");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) begin(call);
        else call.reject("locationPermission");
    }

    private void begin(PluginCall call) {
        Context ctx = getContext();
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("endpoint", call.getString("origin") + "/api")
            .putString("token", call.getString("token"))
            .putString("shift", call.getString("shift"))
            .putString("lang", call.getString("lang", "he"))
            .apply();
        Intent intent = new Intent(ctx, ShiftLocationService.class);
        try {
            ContextCompat.startForegroundService(ctx, intent);
        } catch (SecurityException | IllegalStateException e) {
            ShiftLocationService.clear(ctx);
            call.reject("locationPermission");
            return;
        }
        JSObject r = new JSObject(); r.put("active", true); call.resolve(r);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        ShiftLocationService.clear(getContext());
        getContext().stopService(new Intent(getContext(), ShiftLocationService.class));
        JSObject r = new JSObject(); r.put("active", false); call.resolve(r);
    }

    @PluginMethod
    public void status(PluginCall call) {
        SharedPreferences p = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject r = new JSObject(); r.put("active", p.getString("token", null) != null); call.resolve(r);
    }
}
