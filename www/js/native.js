/* Capacitor köprüsü: Android'de yerel eklentiler, tarayıcıda web yedekleri */
(function () {
  const C = window.Capacitor;
  const isNative = !!(C && C.isNativePlatform && C.isNativePlatform());
  const plug = (name) => {
    if (!isNative) return null;
    try { return (C.Plugins && C.Plugins[name]) || (C.registerPlugin && C.registerPlugin(name)) || null; } catch (e) { return null; }
  };
  const App = plug('App'), Geo = plug('Geolocation'), Bar = plug('SystemBars'), Splash = plug('SplashScreen'), GM = plug('GoogleMaps');

  /** Konum: {lat, lon} ya da hata fırlatır. İzin reddi -> err.denied = true.
      opt.ask === false: izin yoksa sormadan hata (açılışta sessiz ülke tespiti için) */
  async function locate(opt = {}) {
    const noAsk = () => { const e = new Error(L('Konum izni yok')); e.denied = true; e.silent = true; return e; };
    if (Geo) {
      try {
        let st = await Geo.checkPermissions();
        if (opt.ask === false && st.location !== 'granted' && st.coarseLocation !== 'granted') throw noAsk();
        if (st.location !== 'granted' && st.coarseLocation !== 'granted') st = await Geo.requestPermissions({ permissions: ['location', 'coarseLocation'] });
        if (st.location !== 'granted' && st.coarseLocation !== 'granted') { const e = new Error(L('Konum izni verilmedi')); e.denied = true; throw e; }
        const p = await Geo.getCurrentPosition({ enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
        return { lat: p.coords.latitude, lon: p.coords.longitude };
      } catch (e) { if (e.denied) throw e; const x = new Error(e.message || L('Konum alınamadı')); x.denied = /denied|permission/i.test(e.message || ''); throw x; }
    }
    if (opt.ask === false) {
      let ok = false;
      try { ok = navigator.permissions && (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'; } catch (e) { /* */ }
      if (!ok) throw noAsk();
    }
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error(L('Konum desteklenmiyor')));
      navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
        (e) => { const x = new Error(e.code === 1 ? L('Konum izni verilmedi') : L('Konum alınamadı')); x.denied = e.code === 1; rej(x); },
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
    });
  }

  /** Sürekli konum (yolculuk modu). cb({lat, lon, acc}); dönen fonksiyon izlemeyi durdurur. */
  function watch(cb, onErr) {
    let stopped = false, id = null;
    const ok = (p) => p && p.coords && cb({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy });
    if (Geo) {
      Geo.watchPosition({ enableHighAccuracy: true, timeout: 30000, maximumAge: 10000 }, (p, e) => { if (stopped) return; if (e) onErr && onErr(e); else ok(p); })
        .then((x) => { id = x; if (stopped) Geo.clearWatch({ id: x }).catch(() => {}); }).catch((e) => onErr && onErr(e));
      return () => { stopped = true; if (id != null) Geo.clearWatch({ id }).catch(() => {}); };
    }
    if (!navigator.geolocation) { onErr && onErr(new Error(L('Konum desteklenmiyor'))); return () => {}; }
    id = navigator.geolocation.watchPosition(ok, (e) => onErr && onErr(e), { enableHighAccuracy: true, timeout: 30000, maximumAge: 10000 });
    return () => { stopped = true; navigator.geolocation.clearWatch(id); };
  }

  /** Android geri tuşu. handler true dönerse olay tüketildi; değilse uygulama arka plana alınır. */
  function onBack(handler) {
    if (App) App.addListener('backButton', () => { if (!handler()) App.minimizeApp(); });
    else window.addEventListener('keydown', (e) => { if (e.key === 'Escape') handler(); });
  }
  function theme(dark) {
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#15181b' : '#ffffff';
    if (Bar) { Bar.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {}); }
  }
  function ready() { if (Splash) Splash.hide().catch(() => {}); }
  function onResume(cb) { if (App) App.addListener('resume', cb); else document.addEventListener('visibilitychange', () => { if (!document.hidden) cb(); }); }

  /* Google Maps ve Yandex: paylaşımla gelen metin, kısa bağlantıyı açma, rotayı orada açma */
  /** cb(text): uygulama Google Maps ya da Yandex'ten "Paylaş" ile açıldığında (Android) çağrılır */
  function onShared(cb) {
    if (!GM) return;
    const take = () => GM.takeShared().then((r) => { if (r && r.text) cb(r.text); }).catch(() => {});
    GM.addListener('shared', take); take();
  }
  /** Kısa bağlantıyı (maps.app.goo.gl, yandex) uzun adrese çevirir. Tarayıcıda (CORS) mümkün değil: null döner. */
  async function expandUrl(url) {
    if (!GM) return null;
    const r = await GM.expand({ url }); return (r && r.url) || null;
  }
  function openUrl(url) {
    if (GM) return GM.open({ url }).catch(() => { window.open(url, '_blank'); });
    window.open(url, '_blank', 'noopener');
    return Promise.resolve();
  }

  /** Metni paylaşır. Dönen: 'shared' | 'copied' | 'cancel'; hiçbiri olmazsa hata */
  async function share(title, text) {
    if (GM) { await GM.share({ title, text }); return 'shared'; }
    if (navigator.share) {
      try { await navigator.share({ title, text }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancel'; }
    }
    await navigator.clipboard.writeText(text); return 'copied';
  }

  const store = {
    get(k, d) { try { const v = localStorage.getItem('yh.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('yh.' + k, JSON.stringify(v)); } catch (e) { /* yok say */ } },
  };

  /* Yerel bildirimler (yalnız Android uygulaması): kayıtlı rota hatırlatıcıları */
  const LN = plug('LocalNotifications'), RW = plug('RouteWidget');
  const notify = {
    ok: !!LN,
    async perm(ask) {
      if (!LN) return false;
      try { let p = await LN.checkPermissions(); if (p.display !== 'granted' && ask) p = await LN.requestPermissions(); return p.display === 'granted'; }
      catch (e) { return false; }
    },
    /** list: [{id, at (unix sn), title, body}] */
    async schedule(list) {
      if (!LN || !list.length) return;
      await LN.schedule({ notifications: list.map((n) => ({ id: n.id, title: n.title, body: n.body, largeBody: n.body,
        schedule: { at: new Date(n.at * 1000), allowWhileIdle: true } })) });
    },
    async cancel(ids) { if (LN && ids.length) await LN.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {}); },
  };
  /** Ana ekran widget'ına rota özeti: {title, line, risk, color, updated} */
  const widget = (d) => (RW ? RW.update(d).catch(() => {}) : Promise.resolve());

  /* Konuma göre yağmur bildirimi (yalnız Android): arka plan işi yerel kodda, RainAlert.java */
  const RA = plug('RainAlert');
  const rain = {
    ok: !!RA,
    start: (hours) => RA.start({ hours, lang: window.I18N.lang }),
    stop: () => RA.stop(),
    status: () => RA.status(),
    background: () => RA.requestBackground(),
  };

  window.NATIVE = { isNative, rain, locate, watch, notify, widget, onBack, theme, ready, onResume, store, onShared, expandUrl, openUrl, share };
})();
