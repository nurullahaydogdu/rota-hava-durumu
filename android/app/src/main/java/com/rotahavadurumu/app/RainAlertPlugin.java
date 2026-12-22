package com.rotahavadurumu.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Ayarlar ekranı -> yağmur bildirimi köprüsü */
@CapacitorPlugin(name = "RainAlert", permissions = @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }))
public class RainAlertPlugin extends Plugin {

    /** {hours, lang}: açar (ya da ayarını günceller), hemen bir kontrol yapar ve durumu döner */
    @PluginMethod
    public void start(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        RainAlert.prefs(ctx).edit().putBoolean("on", true).putInt("hours", call.getInt("hours", 3))
            .putString("lang", call.getString("lang", "tr")).apply();
        RainAlert.schedule(ctx);
        new Thread(() -> {
            RainAlert.check(ctx, true);
            call.resolve(state(ctx));
        }, "rain-check").start();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        RainAlert.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(state(getContext()));
    }

    /** Konuma "her zaman izin ver". Android 11+ bunun için sistemin izin sayfasını açar. */
    @PluginMethod
    public void requestBackground(PluginCall call) {
        if (RainAlert.hasBackground(getContext())) call.resolve(state(getContext()));
        else requestPermissionForAlias("background", call, "backgroundResult");
    }

    @PermissionCallback
    private void backgroundResult(PluginCall call) {
        call.resolve(state(getContext()));
    }

    private static JSObject state(Context ctx) {
        SharedPreferences p = RainAlert.prefs(ctx);
        return new JSObject().put("on", p.getBoolean("on", false)).put("background", RainAlert.hasBackground(ctx))
            .put("checked", p.getLong("checked", 0)).put("state", p.getString("state", "")).put("start", p.getLong("start", 0));
    }
}
