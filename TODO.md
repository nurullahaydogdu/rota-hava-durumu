# Yapılacaklar

## Sprint 2: Çoklu ülke desteği (konuma göre)

**Hedef:** Uygulama kullanıcının bulunduğu ülkeyi konumdan bulsun ve hava haritasını o ülkede de göstersin. Uzak sunucu ya da GitHub'da veri dosyası tutulmayacak.

**Yaklaşım (karar verildi):**
1. **Paketli ülkeler:** Türkiye, Bulgaristan, Yunanistan ve Gürcistan'ın il/ilçe sınırları uygulamanın içinde gelir. Bu ülkelerde boyalı bölgeler ve yer adlarıyla tam deneyim olur. Beklenen boyut artışı yaklaşık 1,5–2 MB.
2. **Diğer tüm ülkeler (dosyasız mod):** Sınır dosyası yoktur. Haritada (OpenFreeMap) zaten bulunan şehir ve kasaba noktaları kullanılır; havası rozetlerle gösterilir.

### İşler
- [ ] **Ülke tespiti:** Konumdan ülkeyi bul. Konum izni yoksa ayarlardan elle seçilebilsin. Seçim kaydedilsin.
- [ ] **Paketli ülke verisi:** geoBoundaries (açık veri) ADM1/ADM2 sınırlarından BG, GR ve GE paketlerini üret. Türkiye'deki gibi mapshaper ile sadeleştir. Yer adları ve merkez noktaları da pakette olsun. Paketler `www/data/` altına girsin ve yalnızca gerektiğinde (lazy) yüklensin. Lisansları LICENSE-DATA.txt'ye ekle.
- [ ] **Dosyasız mod:** Paketi olmayan ülkelerde, haritada görünen yerleşim noktalarından (place katmanı) koordinat ve ad al. Bu noktaların havasını rozetle göster. Yakınlaştırınca kasabalar da gelsin. İstek sayısı sınırlı tutulsun (yakın noktalar birleştirilsin).
- [ ] **Saat dilimi:** Sabit UTC+3 yerine ülkenin saat dilimini kullan (Open-Meteo `timezone=auto`). Zaman yardımcılarını (util.js `T`) buna göre düzenle.
- [ ] **Sınır ötesi rotalar:** Rota ülke dışına çıkarsa noktalar o ülkenin paketindeki bölge adıyla gösterilsin; paket yoksa en yakın yerleşim adıyla. Saat yerel saatle verilsin (ör. "14:30 Sofya saati").
- [ ] **Dil:** Arayüz metinlerini tek dosyada topla. İngilizce ekle, cihaz diline göre seçilsin. *(Karar bekliyor: yurt dışı kullanıcı hedefleniyor mu?)*
- [ ] **Harita etiketleri:** Seçili dile göre `name:tr` / `name:en` önceliği.
- [ ] **Test:** Her paketli ülkede Keşfet ve rota; dosyasız modda bir ülke (ör. Almanya); ülke değiştirme; sınır ötesi rota; çevrimdışı açılış; demo veri.
- [ ] **Sürüm ve kılavuz:** Sürümü yükselt, imzalı APK üret, kullanım kılavuzu PDF'ini güncelle.

### Açık sorular
- Uygulama sadece kişisel kullanım için mi, yoksa yurt dışından kullanıcılar da hedefleniyor mu? Bu cevap İngilizce arayüz gerekip gerekmediğini belirliyor.
- Başka paketli ülke eklenecek mi? (ör. Almanya gibi gurbetçi ülkeleri; eklenmezse dosyasız modla çalışır.)

## Fikir havuzu (planlanmadı)
- Yağmur radarı katmanı (RainViewer)
- Open-Meteo erişilemezse MET Norway'e geçiş
- Varış süresine trafik payı (%10–20)
- Ana ekran widget'ı / bildirimler
- Google Play için AAB ve yayın adımları
