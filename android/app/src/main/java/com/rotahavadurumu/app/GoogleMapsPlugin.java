package com.rotahavadurumu.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Google Haritalar ve Yandex Haritalar köprüsü.
 * - Google Maps ya da Yandex'ten "Paylaş" ile gönderilen metni (ACTION_SEND text/plain) uygulamaya iletir.
 * - Kısa paylaşım bağlantısını (maps.app.goo.gl, yandex.com.tr/maps/-/...) yönlendirmeleri izleyerek uzun adrese çevirir.
 * - Rotayı Google Maps ya da Yandex Haritalar uygulamasında açar (yoksa tarayıcıda).
 * Bunlardan trafik ya da başka veri okunmaz.
 */
@CapacitorPlugin(name = "GoogleMaps")
public class GoogleMapsPlugin extends Plugin {

    private static final String MAPS_PKG = "com.google.android.apps.maps";
    private static final Pattern HOST_OK = Pattern.compile("^(maps\\.app\\.goo\\.gl|goo\\.gl|g\\.co|([a-z0-9-]+\\.)*google\\.[a-z.]+)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern MAPS_URL = Pattern.compile("https://(www\\.|maps\\.)?google\\.[a-z.]+/maps[^\\s\"'<>\\\\]*", Pattern.CASE_INSENSITIVE);

    private static final String YANDEX_PKG = "ru.yandex.yandexmaps";
    private static final Pattern YANDEX_HOST = Pattern.compile("^(www\\.|maps\\.)?yandex\\.(com\\.tr|[a-z]{2,3})$", Pattern.CASE_INSENSITIVE);

    private String pending;

    @Override
    public void load() {
        Intent i = getActivity().getIntent();
        if (i != null) take(i);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (take(intent)) notifyListeners("shared", new JSObject(), true);
    }

    private boolean take(Intent i) {
        if (!Intent.ACTION_SEND.equals(i.getAction())) return false;
        String t = i.getStringExtra(Intent.EXTRA_TEXT);
        if (t == null || t.trim().isEmpty()) return false;
        String subj = i.getStringExtra(Intent.EXTRA_SUBJECT);
        pending = (subj != null ? subj + "\n" : "") + t;
        i.removeExtra(Intent.EXTRA_TEXT);
        return true;
    }

    /** Bekleyen paylaşım metnini bir kez verir: { text } ya da {} */
    @PluginMethod
    public void takeShared(PluginCall call) {
        JSObject r = new JSObject();
        if (pending != null) r.put("text", pending);
        pending = null;
        call.resolve(r);
    }

    /** Kısa bağlantıyı uzun Google Maps adresine çevirir: { url } */
    @PluginMethod
    public void expand(PluginCall call) {
        final String start = call.getString("url");
        if (start == null) { call.reject("Bağlantı yok"); return; }
        new Thread(() -> {
            try {
                String u = start;
                for (int hop = 0; hop < 8; hop++) {
                    URL url = new URL(u);
                    boolean yandex = YANDEX_HOST.matcher(url.getHost()).matches();
                    if (!"https".equals(url.getProtocol()) || !(yandex || HOST_OK.matcher(url.getHost()).matches())) break;
                    if (yandex && !url.getPath().contains("/-/")) break; // uzun Yandex adresi: rtext içinde
                    if (url.getHost().matches("(?i)^(www\\.|maps\\.)?google\\.[a-z.]+$") && url.getPath().startsWith("/maps")) break;
                    HttpURLConnection c = (HttpURLConnection) url.openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(10000);
                    c.setRequestProperty("Accept-Language", "tr,en;q=0.8");
                    int code = c.getResponseCode();
                    String loc = c.getHeaderField("Location");
                    if (code >= 300 && code < 400 && loc != null) {
                        u = new URL(url, loc).toString();
                        c.disconnect();
                        continue;
                    }
                    if (yandex) { c.disconnect(); break; }
                    // Yönlendirme yoksa sayfanın içindeki ilk Google Maps adresini ara
                    String body = read(c, 300_000);
                    c.disconnect();
                    Matcher m = MAPS_URL.matcher(body.replace("\\u003d", "=").replace("\\u0026", "&").replace("\\/", "/").replace("&amp;", "&"));
                    if (m.find()) u = m.group();
                    break;
                }
                JSObject r = new JSObject();
                r.put("url", u);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Bağlantı açılamadı", e);
            }
        }).start();
    }

    private static String read(HttpURLConnection c, int max) {
        try (InputStream in = c.getResponseCode() >= 400 ? c.getErrorStream() : c.getInputStream()) {
            if (in == null) return "";
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0 && out.size() < max) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    /** Metni Android paylaşım menüsüyle paylaşır (rota özeti ve bağlantısı) */
    @PluginMethod
    public void share(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.isEmpty()) { call.reject("Boş metin"); return; }
        String title = call.getString("title");
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("text/plain");
        i.putExtra(Intent.EXTRA_TEXT, text);
        if (title != null) i.putExtra(Intent.EXTRA_SUBJECT, title);
        try {
            getActivity().startActivity(Intent.createChooser(i, title));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Paylaşacak uygulama yok");
        }
    }

    /** Bağlantıyı Google Maps ya da Yandex Haritalar uygulamasında açar; uygulama yoksa varsayılan tarayıcıda. { app: bool } */
    @PluginMethod
    public void open(PluginCall call) {
        String u = call.getString("url");
        boolean yandex = u != null && u.startsWith("https://yandex.com.tr/maps/");
        if (u == null || !(yandex || u.startsWith("https://www.google.com/maps/"))) { call.reject("Geçersiz bağlantı"); return; }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        JSObject r = new JSObject();
        try {
            i.setPackage(yandex ? YANDEX_PKG : MAPS_PKG);
            getActivity().startActivity(i);
            r.put("app", true);
        } catch (ActivityNotFoundException e) {
            try {
                i.setPackage(null);
                getActivity().startActivity(i);
                r.put("app", false);
            } catch (ActivityNotFoundException e2) {
                call.reject("Bağlantıyı açacak uygulama yok");
                return;
            }
        }
        call.resolve(r);
    }
}
