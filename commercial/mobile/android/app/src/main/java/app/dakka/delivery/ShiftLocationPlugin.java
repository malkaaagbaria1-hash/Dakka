package app.dakka.delivery;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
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
