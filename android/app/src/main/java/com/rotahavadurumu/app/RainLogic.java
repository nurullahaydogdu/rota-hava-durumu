package com.rotahavadurumu.app;

/**
 * Yağmur bildiriminin karar kuralları. Android'e bağımlı değildir (RainLogicTest ile denenir).
 * Zamanlar unix saniyesi. Saatlik yağış değeri, kendi saatinden ÖNCEKİ bir saatin toplamıdır (Open-Meteo tanımı).
 */
final class RainLogic {

    static final int RAIN = 0, SNOW = 1, ICE = 2, STORM = 3;
    static final double MIN_MM = 0.2;
    static final int MIN_PROB = 40;
    private static final long HOUR = 3600;
    /** Bu kadar yer değiştirince aynı yağış yeni yerde yeniden haber verilebilir */
    private static final double MOVED_KM = 30;

    static final class Event {
        long start, end;
        boolean ongoing;
        double mm;
        int prob = -1;
        int kind = RAIN;
    }

    private RainLogic() {}

    /** prob < 0: olasılık bilinmiyor (MET Norway), yalnızca miktara bakılır */
    static boolean wet(double mm, int prob) {
        return mm >= MIN_MM && (prob < 0 || prob >= MIN_PROB);
    }

    static int kind(int code) {
        if (code >= 95) return STORM;
        if (code == 56 || code == 57 || code == 66 || code == 67) return ICE;
        if ((code >= 71 && code <= 77) || code == 85 || code == 86) return SNOW;
        return RAIN;
    }

    /** Önümüzdeki leadHours içinde başlayan (ya da şu an süren) ilk yağış; yoksa null. Araya giren tek kuru saat yağışı bölmez. */
    static Event find(long[] t, double[] mm, int[] prob, int[] code, long now, int leadHours) {
        Event e = null;
        for (int i = 0; i < t.length; i++) {
            long from = t[i] - HOUR;
            if (t[i] <= now) continue;
            boolean wet = wet(mm[i], prob[i]);
            if (e == null) {
                if (from > now + leadHours * HOUR) return null;
                if (!wet) continue;
                e = new Event();
                e.ongoing = from <= now;
                e.start = Math.max(from, now);
            } else if (from > e.end + HOUR) {
                break;
            }
            if (!wet) continue;
            e.end = t[i];
            e.mm += mm[i];
            e.prob = Math.max(e.prob, prob[i]);
            e.kind = Math.max(e.kind, kind(code[i]));
        }
        return e;
    }

    /** Aynı yağış için tek bildirim. lastSent 0: henüz bildirim yok; lastEnd: bildirilen yağışın bitişi. */
    static boolean isNew(Event e, long now, long lastSent, long lastEnd, double movedKm) {
        if (lastSent == 0 || e.start > lastEnd + 2 * HOUR) return true;
        return movedKm >= MOVED_KM && now - lastSent >= 3 * HOUR;
    }

    /** Gece 23:00-07:00 arası sessiz */
    static boolean quiet(int hourOfDay) {
        return hourOfDay >= 23 || hourOfDay < 7;
    }

    static double km(double lat1, double lon1, double lat2, double lon2) {
        double p = Math.PI / 180, a = Math.pow(Math.sin((lat2 - lat1) * p / 2), 2)
            + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.pow(Math.sin((lon2 - lon1) * p / 2), 2);
        return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
    }
}
