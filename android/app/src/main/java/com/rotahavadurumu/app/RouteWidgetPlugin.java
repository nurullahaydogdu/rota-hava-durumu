package com.rotahavadurumu.app;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Uygulama -> ana ekran widget'ı köprüsü: rota özetini kaydeder ve widget'ları yeniler. */
@CapacitorPlugin(name = "RouteWidget")
public class RouteWidgetPlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        Context ctx = getContext();
        ctx.getSharedPreferences(RouteWidget.PREFS, Context.MODE_PRIVATE).edit()
            .putString("title", clip(call.getString("title", ""), 60))
            .putString("line", clip(call.getString("line", ""), 80))
            .putString("risk", clip(call.getString("risk", ""), 90))
            .putString("color", call.getString("color", "#2f9e5f"))
            .putString("updated", clip(call.getString("updated", ""), 40))
            .apply();
        RouteWidget.refreshAll(ctx);
        call.resolve(new JSObject().put("ok", true));
    }

    private static String clip(String s, int n) {
        if (s == null) return "";
        return s.length() > n ? s.substring(0, n - 1) + "…" : s;
    }
}
