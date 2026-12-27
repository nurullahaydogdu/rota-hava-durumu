# Yapılacaklar

## Sprint 2: Çoklu ülke desteği (konuma göre)

**Hedef:** Uygulama kullanıcının bulunduğu ülkeyi konumdan bulsun ve hava haritasını o ülkede de göstersin. Uzak sunucu ya da GitHub'da veri dosyası tutulmayacak.

**Yaklaşım (karar verildi):**
1. **Paketli ülkeler:** Türkiye, Bulgaristan, Yunanistan ve Gürcistan'ın il/ilçe sınırları uygulamanın içinde gelir. Bu ülkelerde boyalı bölgeler ve yer adlarıyla tam deneyim olur. Beklenen boyut artışı yaklaşık 1,5–2 MB.
2. **Diğer tüm ülkeler (dosyasız mod):** Sınır dosyası yoktur. Haritada (OpenFreeMap) zaten bulunan şehir ve kasaba noktaları kullanılır; havası rozetlerle gösterilir.

### İşler
- [x] **Ülke tespiti:** Konumdan ülkeyi bul. Konum izni yoksa ayarlardan elle seçilebilsin. Seçim kaydedilsin.
- [x] **Paketli ülke verisi:** geoBoundaries (açık veri) ADM1/ADM2 sınırlarından BG, GR ve GE paketlerini üret. Türkiye'deki gibi mapshaper ile sadeleştir. Yer adları ve merkez noktaları da pakette olsun. Paketler `www/data/` altına girsin ve yalnızca gerektiğinde (lazy) yüklensin. Lisansları LICENSE-DATA.txt'ye ekle.
- [x] **Dosyasız mod:** Paketi olmayan ülkelerde, haritada görünen yerleşim noktalarından (place katmanı) koordinat ve ad al. Bu noktaların havasını rozetle göster. Yakınlaştırınca kasabalar da gelsin. İstek sayısı sınırlı tutulsun (yakın noktalar birleştirilsin).
- [x] **Saat dilimi:** Sabit UTC+3 yerine ülkenin saat dilimini kullan (Open-Meteo `timezone=auto`). Zaman yardımcılarını (util.js `T`) buna göre düzenle.
- [x] **Sınır ötesi rotalar:** Rota ülke dışına çıkarsa noktalar o ülkenin paketindeki bölge adıyla gösterilsin; paket yoksa en yakın yerleşim adıyla. Saat yerel saatle verilsin (ör. "14:30 Sofya saati").
- [x] **Test:** Her paketli ülkede Keşfet ve rota; dosyasız modda bir ülke (ör. Almanya); ülke değiştirme; sınır ötesi rota; çevrimdışı açılış; demo veri.
- [x] **Ara duraklar:** Rota düzenlemede başlangıç ve varış arasına durak ekle, sil, sırala (OSRM çoklu koordinat).
- [x] **Sürüm ve kılavuz:** Kılavuz 1.1.0 güncellendi; imzalı 1.1.0 APK yayınlandı (sonra 1.2.0).

### Kararlar
- Uygulama şimdilik **kişisel kullanım** için. Arayüz Türkçe; Sprint 3'te İngilizce eklendi (cihaz dili Türkçe değilse otomatik İngilizce).
- Paketli ülkeler şimdilik yalnızca **TR, BG, GR, GE**. Diğer ülkeler (ör. Almanya) dosyasız modla çalışacak.

## Sprint 3: Rota deneyimi

### İşler
- [x] **Alternatif güzergahlar:** OSRM `alternatives` ile 2-3 yol al, her birinin süre ve risk skorunu yan yana göster, seçileni uygula.
- [x] **Kayıtlı rotalar:** Rotayı adlandırıp sabitle ("Ev → İş"); son rotalardan ayrı liste, sil/yeniden adlandır.
- [x] **iPhone sürümü çevrimdışı:** GitHub Pages sürümüne service worker; uygulama dosyaları ve veri paketleri önbellekten açılsın.
- [x] **Güneşe karşı sürüş uyarısı:** Gün doğumu/batımında güneş yol yönündeyse göz kamaşması uyarısı (rota yönü + güneş konumu).
- [x] **Rakım ve dağ geçidi:** Yol boyunca rakım profili; yüksek noktalarda kar/buzlanma riskini öne çıkar.
- [x] **Yolculuk modu:** Yola çıkınca konumu takip et, kalan yolun havasını ve varış saatlerini güncelle.
- [x] **Mola planlayıcı:** Molayı riskli bölümden hemen önceki yerleşime öner.
- [x] **Teknik:** Risk ve zaman hesapları için birim testleri; sürüm numarası tek yerden.
- [x] **Trafik payı:** Ayarlardan varış süresine %0/10/20 pay.
- [x] **Yağmur radarı:** RainViewer radar katmanı (en son kare, 10 dk'da bir yenilenir), aç/kapa. Ücretsiz API 2026'dan beri yalnız geçmiş 2 saat, yakınlaştırma 7.
- [x] **MET Norway yedeği:** Open-Meteo erişilemezse MET Norway'den temel değişkenler.
- [x] **İngilizce arayüz:** Dil seçimi (Otomatik/Türkçe/English, Ayarlar), dile göre harita etiketleri ve yer arama. Sözlük `www/js/i18n-en.js`, eksik çeviriyi `npm test` yakalar.
- [x] **Bildirimler ve widget:** Kayıtlı rotaya günlük hatırlatıcı (kalkıştan 30 dk önce, @capacitor/local-notifications; metin uygulama açıldıkça güncellenir); Android ana ekran widget'ı son rotanın özetini gösterir (RouteWidget).
- [x] **Yağmur bildirimi:** Konuma göre arka plan kontrolü (RainJob + RainAlert, kurallar RainLogic); Ayarlar'da aç/kapa ve 1/3/6 saat önceden.

## Yayın öncesi UX düzeltmeleri (1.6.0)
- [x] Tahmin ya da veri yokken "risk yok" / "Uygun" denmez; rota alınamazsa formda kalıcı açıklama ve Tekrar dene.
- [x] En iyi kalkış yıldızı ve metni aynı saati anlatır (`ROUTE.pickBest`).
- [x] Sonuçta önce uyarılar; aynı havalı bölümler tek satır (`ROUTE.stretches`); "ertesi gün"; Yoldayım açıklaması; Renkler düğmesi.
- [x] Kota (sunucusuz): Keşfet verisi 3 saat taze sayılır, komşu ülkelerden daha az nokta sorulur, rakım cihazda saklanır.

## Ertelendi
- Yeni ülke paketleri (ör. Almanya): vazgeçildi. TR, BG, GR, GE çizimleri kalır; diğer tüm ülkelerde hava, haritadaki şehir/kasaba noktalarıyla (dosyasız mod) gösterilir.
- Google Play ve App Store yayın süreci (AAB, mağaza kayıtları); zamanı gelince bakılacak.
