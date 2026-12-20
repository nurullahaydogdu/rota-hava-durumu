package com.rotahavadurumu.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.widget.RemoteViews;

/**
 * Ana ekran widget'ı: son (ya da hatırlatıcılı) rotanın özeti.
 * Veriyi uygulama yazar (RouteWidgetPlugin -> SharedPreferences "route_widget"); widget yalnızca gösterir.
 * Dokununca uygulama açılır.
 */
public class RouteWidget extends AppWidgetProvider {

    static final String PREFS = "route_widget";

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, views(ctx));
    }

    static RemoteViews views(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_route);
        String title = p.getString("title", null);
        if (title == null) {
            v.setTextViewText(R.id.w_title, ctx.getString(R.string.widget_empty_title));
            v.setTextViewText(R.id.w_line, ctx.getString(R.string.widget_empty_line));
            v.setTextViewText(R.id.w_risk, "");
            v.setTextViewText(R.id.w_updated, "");
        } else {
            v.setTextViewText(R.id.w_title, title);
            v.setTextViewText(R.id.w_line, p.getString("line", ""));
            v.setTextViewText(R.id.w_risk, p.getString("risk", ""));
            v.setTextViewText(R.id.w_updated, p.getString("updated", ""));
        }
        int c = Color.parseColor("#2f9e5f");
        try { c = Color.parseColor(p.getString("color", "#2f9e5f")); } catch (IllegalArgumentException e) { /* varsayılan */ }
        v.setInt(R.id.w_bar, "setBackgroundColor", c);
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.w_root, pi);
        return v;
    }

    /** Kayıtlı veriyi tüm widget'lara uygula */
    static void refreshAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, RouteWidget.class));
        for (int id : ids) mgr.updateAppWidget(id, views(ctx));
    }
}
