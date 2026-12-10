# Yapılacaklar

## Sprint 2: Çoklu ülke desteği (konuma göre)

**Hedef:** Uygulama kullanıcının bulunduğu ülkeyi konumdan bulsun. O ülkenin il/ilçe (bölge) sınırlarını bir kez indirip telefonda saklasın. Bundan sonra harita, hava ve rota o ülkede de Türkiye'deki gibi çalışsın. Uygulama büyümesin; sadece kullanılan ülkenin verisi insin.

**Başlangıç ülkeleri:** Türkiye (uygulamanın içinde gelir), Bulgaristan, Yunanistan, Gürcistan.

### İşler
- [ ] **Ülke tespiti:** Konumdan ülkeyi bul. Konum izni yoksa ayarlardan elle seçilebilsin. Seçim kaydedilsin.
- [ ] **Ülke veri paketleri:** geoBoundaries (açık veri) ADM1/ADM2 sınırlarından il/ilçe paketleri üret. Türkiye'deki gibi sadeleştir (mapshaper). Yer adları ve merkez noktaları da pakette olsun.
- [ ] **Paketleri yayınla:** Paketleri GitHub'a (repo veya Release) koy. Uygulama oradan indirsin. CSP'ye ilgili adresi ekle.
- [ ] **İndirme ve önbellek:** Paket ilk kullanımda insin ve IndexedDB'de kalsın. Sürüm kontrolüyle güncellensin. İnmezse anlaşılır bir hata ve "tekrar dene" göster.
- [ ] **Saat dilimi:** Sabit UTC+3 yerine ülkenin saat dilimini kullan (Open-Meteo `timezone=auto`). Zaman yardımcılarını (util.js `T`) buna göre düzenle.
- [ ] **Sınır ötesi rotalar:** Rota ülke dışına çıkarsa noktalar en yakın bölge/şehir adıyla ve yerel saatle gösterilsin (ör. "14:30 Sofya saati").
- [ ] **Dil:** Arayüz metinlerini tek dosyada topla. İngilizce ekle, cihaz diline göre seçilsin. *(Karar bekliyor: yurt dışı kullanıcı hedefleniyor mu?)*
- [ ] **Harita etiketleri:** Seçili dile göre `name:tr` / `name:en` önceliği.
- [ ] **Test:** Her başlangıç ülkesinde Keşfet ve rota; ülke değiştirme; çevrimdışı açılış; demo veri.
- [ ] **Sürüm ve kılavuz:** Sürümü yükselt, imzalı APK üret, kullanım kılavuzu PDF'ini güncelle.

### Açık sorular
- Uygulama sadece kişisel kullanım için mi, yoksa yurt dışından kullanıcılar da hedefleniyor mu? Bu cevap İngilizce arayüz gerekip gerekmediğini belirliyor.
- Başlangıç ülke listesi yeterli mi? (Almanya gibi gurbetçi ülkeleri eklenecek mi?)

## Fikir havuzu (planlanmadı)
- Yağmur radarı katmanı (RainViewer)
- Open-Meteo erişilemezse MET Norway'e geçiş
- Varış süresine trafik payı (%10–20)
- Ana ekran widget'ı / bildirimler
- Google Play için AAB ve yayın adımları
