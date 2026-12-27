# Rota Hava Durumu — Android uygulaması (v1.6.0)

Ücretsiz yol hava durumu uygulaması. Türkiye'de uzaktan 81 il, yaklaştıkça 973 ilçe; Bulgaristan, Yunanistan ve
Gürcistan'da da il/ilçe düzeyinde tam harita, diğer ülkelerde haritadaki şehir noktaları. Rotada her nokta oraya
**varacağın saatin** havasıyla, o yerin yerel saatiyle gösterilir. Reklam yok, hesap yok, sunucu yok.

## Kurulum
`RotaHavaDurumu-1.6.0.apk` dosyasını telefona at ve aç ("Bilinmeyen kaynaklardan yükleme" izni gerekir).
Android 8.0 (API 26) ve üzeri; güncel Android System WebView önerilir.

## Özellikler
- **Keşfet:** tam ekran harita, il → ilçe geçişi, 7 gün × saatlik zaman şeridi, ▶ oynat, gece/gündüz simgeleri,
  bir yere dokununca alt sayfada anlık değerler, sürüş riski ve 7 günlük grafik.
- **Ülke:** konumdan otomatik bulunur (izin yoksa Ayarlar > Ülke'den seçilir). TR, BG, GR, GE paketli (sınırlar uygulamada,
  gerektiğinde yüklenir); diğer ülkelerde dosyasız mod: haritadaki şehir/kasaba noktalarının havası rozetlerle, görünümde en fazla 40 nokta.
  Saat şeridi ülkenin saat diliminde (Open-Meteo `timezone=auto`, yaz saati dahil).
- **Rota:** il/ilçe arama (çevrimdışı; paketsiz ülkeler için Open-Meteo yer arama), 📍 Konumum, haritadan seçme,
  **ara duraklar** (en fazla 8; ekle, sil, yukarı taşı), sınır ötesi rotada bölge adı ve yerel saat ("Sofya saati"), kalkış (Şimdi / Yoldayım / +1 / +3 / Yarın 07:00 / Özel),
  risk renkli güzergah (kırmızı bölümler kesik çizgi), gruplanmış uyarı kartları, **en iyi kalkış saati** (48 saat) + Uygula,
  dikey yol çizelgesi, son rotalar.
- **Sprint 3:** alternatif güzergahlar (süre + risk), kayıtlı rotalar ve günlük hatırlatıcı bildirimi, ana ekran widget'ı,
  mola önerisi, trafik payı, göz kamaşması uyarısı, rakım profili (rakıma göre sıcaklık/kar), "Yoldayım" (saatler ve hava konuma göre canlı),
  yağmur radarı (RainViewer), MET Norway yedeği, İngilizce arayüz, iPhone/tarayıcı sürümünde çevrimdışı açılış.
- **Paylaş:** rota özetini ve aynı rotayı sitede açan bağlantıyı gönderir (duraklar bağlantının # kısmında, sunucuya gitmez).
- **Yağmur bildirimi (Android, isteğe bağlı):** Ayarlar'dan açılır; bulunduğun yere yağmur/kar yaklaşınca 1, 3 ya da 6 saat önceden haber verir.
  Telefon yaklaşık 30 dakikada bir kendisi kontrol eder (JobScheduler, sunucu yok; günde en fazla ~50 istek), aynı yağış için tek bildirim atar, 23:00–07:00 arası sessizdir.
  Konuma "Her zaman izin ver" seçilmezse uygulamanın son açıldığı yere bakar.
- **Canlı trafik (isteğe bağlı):** Ayarlar'dan açılır, kullanıcının kendi ücretsiz TomTom anahtarıyla çalışır; varış saatleri trafiğe göre
  hesaplanır, yavaşlayan yollar haritada görünür. TR, BG, GR kapsamda; Gürcistan'da trafik verisi yok.
- **Google Maps ve Yandex:** rotayı duraklarıyla orada aç (canlı trafik); orada **Paylaş** deyip ya da bağlantıyı yapıştırarak rotayı buraya aktar.
- **Ayarlar:** tema (sistem/açık/koyu, harita da koyu olur), nokta aralığı (10/20/40 km), mola (2 saatte 15/30 dk).
- Android geri tuşu zinciri, kenardan kenara ekran, alt sayfa (sürükle: kısa / yarım / tam), ilk açılış ekranı.
- Çevrimdışı / servis sınırı: son 24 saatin verisi önbellekten gösterilir; veri ya da tahmin yoksa bu açıkça yazılır, "risk yok" denmez.
- Yol çizelgesinde havası aynı giden bölümler tek satırda toplanır, dokununca yerler açılır.

## Teknik
| Parça | Seçim |
|---|---|
| Kabuk | Capacitor 9.1 (WebView), eklentiler: App, Geolocation, SplashScreen; SystemBars (çekirdek) |
| Harita | MapLibre GL JS 5 + OpenFreeMap (stil sadeleştirilip uygulamaya gömülü, Türkçe adlar) |
| Hava | Open-Meteo `best_match`, 10 değişken, POST toplu istek (200 konum), dakikalık hız sınırlayıcı, 429 yönetimi, IndexedDB (1 sa taze / 24 sa kullanılabilir) |
| Rota | OSRM (FOSSGIS), polyline6, 1 istek/sn, yedek routing.openstreetmap.de |
| Veri | TR: 81 il + 973 ilçe (Overture/OSM, ODbL) · BG/GR/GE: geoBoundaries paketleri (`tools/build-packs.py`) · ülke tespiti: Natural Earth 1:110m (`tools/build-countries.py`) |

Klasörler: `www/` web uygulaması · `android/` Android projesi · `assets/` ikon ve açılış görselleri.
Tarayıcıda deneme: `cd www && python3 -m http.server 8000` → `http://localhost:8000/?demo` (yapay veri).

## Yeniden derleme
Sürüm yalnızca `package.json`'da tutulur: `npm version minor` (ya da `patch`) Android `versionName`/`versionCode`, User-Agent, service worker önbelleği ve README'yi birlikte günceller. Testler: `npm test`.
```bash
npm install
npx cap sync android
cd android && ./gradlew assembleRelease   # JDK 21 + Android SDK (platform 37) gerekir
```
**İmza anahtarı:** `android/keystore/rota-hava-durumu-release.jks`, şifreler `android/keystore.properties` içinde.
Bu iki dosyayı **güvenli bir yerde yedekle**: aynı anahtar olmadan güncelleme yayınlanamaz. Herkese açık bir depoya koyma.

## Bilinen sınırlar
- Open-Meteo ücretsiz katmanı IP başına günde 10.000 konum çağrısı; mobil operatörlerde ortak IP (CGNAT) nedeniyle
  dolabilir — o durumda kayıtlı veri gösterilir. Uygulama büyürse önbellekli küçük bir proxy (ör. Cloudflare Worker) önerilir.
- Yağmur bildirimi: telefon uzun süre hareketsizken ya da pil tasarrufundayken Android kontrolü geciktirebilir. Open-Meteo ücretsiz katmanı
  ticari olmayan kullanım içindir; uygulama reklamlı ya da ücretli olursa ücretli plan gerekir. Google Play'e çıkılırsa arka plan konumu ayrıca onay ister.
- OSRM/FOSSGIS sunucuları garanti vermez ve yoğun kullanım için değildir.
- Canlı trafik kapalıyken varış saatleri trafiksiz tahmindir.

## Lisanslar
Hava: Open-Meteo.com (CC BY 4.0) · Harita: OpenFreeMap, OpenMapTiles, © OpenStreetMap katkıcıları ·
Sınırlar: Overture Maps / OSM (ODbL), geoBoundaries (kamu malı, CC BY 3.0/4.0), Natural Earth (kamu malı); ayrıntılar `www/data/LICENSE-DATA.txt` · MapLibre GL JS (BSD-3) · Hanken Grotesk (OFL).
