package com.rotahavadurumu.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.time.Instant;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Konuma göre yağmur bildirimi. RainJob yaklaşık 30 dakikada bir check() çağırır: konumu bulur, saatlik yağışı alır,
 * yaklaşan yağış varsa bir kez haber verir. Sunucu yok; telefon doğrudan Open-Meteo'ya (yedek: MET Norway) sorar.
 * "Her zaman" konum izni yoksa uygulama açıkken kaydedilen son konum kullanılır.
 */
final class RainAlert {

    static final String PREFS = "rain_alert";
    private static final String TAG = "RainAlert", CHANNEL = "rain";
    private static final int JOB_ID = 6001, NOTIFICATION_ID = 6001;
    private static final long PERIOD_MS = 30 * 60 * 1000L, FRESH_FIX_MS = 30 * 60 * 1000L, OLD_FIX_MS = 6 * 3600 * 1000L;

    private RainAlert() {}

    static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /* --- Zamanlama --- */

    /** Zaten kuruluysa dokunmaz: yeniden kurmak 30 dakikalık sayacı sıfırlar */
    static void schedule(Context ctx) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        if (js.getPendingJob(JOB_ID) != null) return;
        js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(ctx, RainJob.class))
            .setPeriodic(PERIOD_MS)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build());
    }

    static void stop(Context ctx) {
        ctx.getSystemService(JobScheduler.class).cancel(JOB_ID);
        ctx.getSystemService(NotificationManager.class).cancel(NOTIFICATION_ID);
        prefs(ctx).edit().clear().apply();
    }

    /* --- Kontrol (arka plan iş parçacığında) --- */

    /** foreground: uygulama açık, "her zaman" izni gerekmeden konum alınabilir */
    static synchronized void check(Context ctx, boolean foreground) {
        SharedPreferences p = prefs(ctx);
        if (!p.getBoolean("on", false)) return;
        long now = System.currentTimeMillis() / 1000;
        Location live = locate(ctx, foreground);
        if (live != null) {
            p.edit().putFloat("lat", (float) live.getLatitude()).putFloat("lon", (float) live.getLongitude()).apply();
        } else if (!p.contains("lat")) {
            p.edit().putLong("checked", now).putString("state", "loc").apply();
            return;
        }
        double lat = p.getFloat("lat", 0), lon = p.getFloat("lon", 0);
        RainLogic.Event e;
        try {
            e = forecast(ctx, lat, lon, now, p.getInt("hours", 3));
        } catch (IOException | JSONException | RuntimeException x) {
            Log.w(TAG, "hava alınamadı", x);
            p.edit().putLong("checked", now).putString("state", "net").apply();
            return;
        }
        // Ağ beklenirken kapatılmış olabilir
        if (!p.getBoolean("on", false)) return;
        SharedPreferences.Editor ed = p.edit().putLong("checked", now).putString("state", e == null ? "dry" : "rain")
            .putLong("start", e == null ? 0 : e.start);
        if (e != null) {
            long sent = p.getLong("sent", 0), end = p.getLong("sentEnd", 0);
            double moved = RainLogic.km(lat, lon, p.getFloat("sentLat", (float) lat), p.getFloat("sentLon", (float) lon));
            if (!RainLogic.isNew(e, now, sent, end, moved)) {
                ed.putLong("sentEnd", Math.max(end, e.end));
            } else if (!RainLogic.quiet(Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) && show(ctx, e, live != null)) {
                ed.putLong("sent", now).putLong("sentEnd", e.end).putFloat("sentLat", (float) lat).putFloat("sentLon", (float) lon);
            }
        }
        ed.apply();
    }

    /* --- Konum --- */

    private static boolean granted(Context ctx, String perm) {
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean hasForeground(Context ctx) {
        return granted(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) || granted(ctx, Manifest.permission.ACCESS_FINE_LOCATION);
    }

    static boolean hasBackground(Context ctx) {
        return hasForeground(ctx) && (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || granted(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION));
    }

    private static Location locate(Context ctx, boolean foreground) {
        if (foreground ? !hasForeground(ctx) : !hasBackground(ctx)) return null;
        LocationManager lm = ctx.getSystemService(LocationManager.class);
        try {
            Location best = null;
            for (String name : lm.getProviders(true)) {
                Location l = null;
                try { l = lm.getLastKnownLocation(name); } catch (SecurityException e) { /* yaklaşık izinle GPS okunamaz */ }
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
            long age = best == null ? Long.MAX_VALUE : System.currentTimeMillis() - best.getTime();
            if (age <= FRESH_FIX_MS) return best;
            Location now = current(ctx, lm);
            return now != null ? now : age <= OLD_FIX_MS ? best : null;
        } catch (SecurityException e) {
            return null;
        }
    }

    /** Pil için GPS açılmaz: birleşik ya da ağ konumu yeterli */
    @SuppressLint("MissingPermission") // izin locate() içinde denetlenir
    private static Location current(Context ctx, LocationManager lm) {
        String name = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && lm.isProviderEnabled(LocationManager.FUSED_PROVIDER)
            ? LocationManager.FUSED_PROVIDER : LocationManager.NETWORK_PROVIDER;
        if (!lm.getAllProviders().contains(name) || !lm.isProviderEnabled(name)) return null;
        AtomicReference<Location> out = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        CancellationSignal cancel = new CancellationSignal();
        LocationManagerCompat.getCurrentLocation(lm, name, cancel, Runnable::run, (l) -> { out.set(l); done.countDown(); });
        try {
            if (!done.await(20, TimeUnit.SECONDS)) cancel.cancel();
        } catch (InterruptedException e) {
            cancel.cancel();
            Thread.currentThread().interrupt();
        }
        return out.get();
    }

    /* --- Hava --- */

    private static RainLogic.Event forecast(Context ctx, double lat, double lon, long now, int hours) throws IOException, JSONException {
        // İki ondalık (yaklaşık 1 km) yeterli; tam konum gönderilmez
        String at = String.format(Locale.ROOT, "%.2f", lat), on = String.format(Locale.ROOT, "%.2f", lon);
        try {
            return openMeteo(get(ctx, "https://api.open-meteo.com/v1/forecast?latitude=" + at + "&longitude=" + on
                + "&hourly=precipitation,precipitation_probability,weather_code&forecast_hours=24&timeformat=unixtime"), now, hours);
        } catch (IOException | JSONException e) {
            Log.w(TAG, "Open-Meteo yanıt vermedi, MET Norway deneniyor", e);
            return met(get(ctx, "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=" + at + "&lon=" + on), now, hours);
        }
    }

    private static RainLogic.Event openMeteo(String body, long now, int hours) throws JSONException {
        JSONObject h = new JSONObject(body).getJSONObject("hourly");
        JSONArray time = h.getJSONArray("time"), pr = h.getJSONArray("precipitation"),
            pb = h.getJSONArray("precipitation_probability"), wc = h.getJSONArray("weather_code");
        int n = time.length();
        long[] t = new long[n];
        double[] mm = new double[n];
        int[] prob = new int[n], code = new int[n];
        for (int i = 0; i < n; i++) {
            t[i] = time.getLong(i);
            mm[i] = pr.optDouble(i, 0);
            prob[i] = pb.optInt(i, -1);
            code[i] = wc.optInt(i, 0);
        }
        return RainLogic.find(t, mm, prob, code, now, hours);
    }

    /** MET değeri SONRAKİ saatin toplamıdır; Open-Meteo düzenine çevirmek için bir saat ileri yazılır */
    private static RainLogic.Event met(String body, long now, int hours) throws JSONException {
        JSONArray ts = new JSONObject(body).getJSONObject("properties").getJSONArray("timeseries");
        int n = Math.min(24, ts.length());
        long[] t = new long[n];
        double[] mm = new double[n];
        int[] prob = new int[n], code = new int[n];
        for (int i = 0; i < n; i++) {
            JSONObject x = ts.getJSONObject(i), next = x.getJSONObject("data").optJSONObject("next_1_hours");
            t[i] = Instant.parse(x.getString("time")).getEpochSecond() + 3600;
            prob[i] = -1;
            if (next == null) continue;
            mm[i] = next.getJSONObject("details").optDouble("precipitation_amount", 0);
            String s = next.getJSONObject("summary").optString("symbol_code");
            code[i] = s.contains("thunder") ? 95 : s.contains("snow") ? 73 : s.contains("sleet") ? 66 : 61;
        }
        return RainLogic.find(t, mm, prob, code, now, hours);
    }

    private static String get(Context ctx, String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", "RotaHavaDurumu/" + version(ctx) + " (Android; free non-commercial app)");
            int status = c.getResponseCode();
            if (status < 200 || status > 299) throw new IOException("HTTP " + status);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                for (int k; (k = in.read(buf)) > 0; ) out.write(buf, 0, k);
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    private static String version(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "0";
        }
    }

    /* --- Bildirim --- */

    /** Bildirim izni kapalıysa false: yağış "haber verildi" sayılmaz */
    private static boolean show(Context ctx, RainLogic.Event e, boolean live) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (!nm.areNotificationsEnabled()) return false;
        // Metinler telefonun değil uygulamanın dilinde
        String lang = prefs(ctx).getString("lang", "tr");
        Configuration cfg = new Configuration(ctx.getResources().getConfiguration());
        cfg.setLocale(Locale.forLanguageTag(lang));
        Context lc = ctx.createConfigurationContext(cfg);

        nm.createNotificationChannel(new NotificationChannel(CHANNEL, lc.getString(R.string.rain_channel), NotificationManager.IMPORTANCE_DEFAULT));
        String kind = lc.getResources().getStringArray(R.array.rain_kinds)[e.kind];
        SimpleDateFormat hm = new SimpleDateFormat("HH:mm", Locale.ROOT);
        String from = hm.format(new Date(e.start * 1000)), to = hm.format(new Date(e.end * 1000));
        String title = e.ongoing ? lc.getString(R.string.rain_title_now, kind) : lc.getString(R.string.rain_title, from, kind);
        String mm = String.format(Locale.forLanguageTag(lang), "%.1f", e.mm);
        String body = lc.getString(live ? R.string.rain_here : R.string.rain_last) + " "
            + (e.ongoing ? lc.getString(R.string.rain_until, to, mm) : lc.getString(R.string.rain_between, from, to, mm))
            + (e.prob >= 0 ? " " + lc.getString(R.string.rain_prob, e.prob) : "");
        Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification n = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_route)
            .setColor(0xFF1652C0)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(PendingIntent.getActivity(ctx, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setAutoCancel(true)
            .build();
        nm.notify(NOTIFICATION_ID, n);
        return true;
    }
}
