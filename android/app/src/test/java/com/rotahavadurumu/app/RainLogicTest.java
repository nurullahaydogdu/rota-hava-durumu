package com.rotahavadurumu.app;

import static org.junit.Assert.*;

import org.junit.Test;

/** Şu an = 10:30; saatlik değerler 10:00'dan başlar ve bir önceki saatin toplamıdır */
public class RainLogicTest {

    private static final long H = 3600, TEN = 1_800_000_000L / H * H, NOW = TEN + H / 2;

    private static RainLogic.Event find(int lead, double... mm) {
        return findWith(lead, 80, 61, mm);
    }

    private static RainLogic.Event findWith(int lead, int p, int c, double... mm) {
        long[] t = new long[mm.length];
        int[] prob = new int[mm.length], code = new int[mm.length];
        for (int i = 0; i < mm.length; i++) { t[i] = TEN + i * H; prob[i] = p; code[i] = c; }
        return RainLogic.find(t, mm, prob, code, NOW, lead);
    }

    @Test
    public void yagisOncekiSaattenBaslar() {
        // 13:00 değeri 12:00-13:00 arasını anlatır
        RainLogic.Event e = find(3, 0, 0, 0, 1.5, 2, 0, 0, 0);
        assertEquals(TEN + 2 * H, e.start);
        assertEquals(TEN + 4 * H, e.end);
        assertEquals(3.5, e.mm, 1e-9);
        assertFalse(e.ongoing);
    }

    @Test
    public void suredisindakiVeGecmisYagisSayilmaz() {
        assertNull(find(1, 0, 0, 0, 1.5, 2));
        assertNull(find(3, 5, 0, 0, 0, 0));
    }

    @Test
    public void suAnSurenYagis() {
        RainLogic.Event e = find(1, 0, 1, 1, 0, 0);
        assertTrue(e.ongoing);
        assertEquals(NOW, e.start);
        assertEquals(TEN + 2 * H, e.end);
    }

    @Test
    public void tekKuruSaatBolmezIkiSaatBoler() {
        assertEquals(TEN + 5 * H, find(3, 0, 0, 1, 1, 0, 1, 0).end);
        assertEquals(TEN + 3 * H, find(3, 0, 0, 1, 1, 0, 0, 1).end);
    }

    @Test
    public void azVeDusukOlasilikliYagisSayilmaz() {
        assertNull(find(3, 0, 0.1, 0.1, 0.1));
        assertNull(findWith(3, 20, 61, 0, 2, 2));
        assertNotNull(findWith(3, -1, 61, 0, 2, 2)); // olasılık bilinmiyor
    }

    @Test
    public void tur() {
        assertEquals(RainLogic.SNOW, findWith(3, 80, 73, 0, 1).kind);
        assertEquals(RainLogic.STORM, findWith(3, 80, 95, 0, 1).kind);
        assertEquals(RainLogic.ICE, findWith(3, 80, 66, 0, 1).kind);
        assertEquals(RainLogic.RAIN, findWith(3, 80, 81, 0, 1).kind);
    }

    @Test
    public void ayniYagisBirKezBildirilir() {
        RainLogic.Event e = find(3, 0, 0, 1, 1, 0);
        assertTrue(RainLogic.isNew(e, NOW, 0, 0, 0));
        assertFalse(RainLogic.isNew(e, NOW, NOW - H / 2, e.end, 0));
        assertFalse(RainLogic.isNew(e, NOW, NOW - H, e.end, 100)); // yolda: en sık 3 saatte bir
        assertTrue(RainLogic.isNew(e, NOW, NOW - 4 * H, e.end, 100));
        assertTrue(RainLogic.isNew(e, NOW, NOW - 9 * H, NOW - 5 * H, 0)); // yeni yağış
    }

    @Test
    public void geceSessiz() {
        assertTrue(RainLogic.quiet(23) && RainLogic.quiet(3) && RainLogic.quiet(6));
        assertFalse(RainLogic.quiet(7) || RainLogic.quiet(22));
    }

    @Test
    public void uzaklik() {
        assertEquals(350, RainLogic.km(41.01, 28.98, 39.93, 32.86), 15); // İstanbul-Ankara
    }
}
