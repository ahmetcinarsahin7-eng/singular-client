# Sürüm notları

## 0.5.6 — 8 Aralık 2026
- Ana ekrandaki karakter artık 3D ve mouse ile döndürülebilir (boştayken hafif sallanır); giriş öncesi varsayılan avatar gösterilir

## 0.5.5 — 8 Aralık 2026
- Düzeltme: Profil oluşturma ekranındaki yükleyici metni güncellendi (Fabric/Quilt zaten profili düzenleyerek eklenebiliyor)

## 0.5.4 — 8 Aralık 2026
- Düzeltme: Ayarlar menüsü sekmeleri temaya uygun şekilde yeniden stillendi (düz gri görünüyordu)

## 0.5.3 — 8 Aralık 2026
- Düzeltme: Mod/shader/resource pack ikonları artık görünüyor (güvenlik politikası uzak görselleri engelliyordu)

## 0.5.2 — 6 Aralık 2026
- Mağaza'ya kurucuya özel "Genesis" rütbesi eklendi (prizmatik rozet + aura, her şey kilitsiz, satın alınamaz)

## 0.5.1 — 6 Aralık 2026
- Yeni Mağaza sayfası (kozmik/fizik temalı): rütbeler (Photon, Quark, Higgs, Dark Matter, Singularity) + cosmetic kataloğu (pelerin/iz/emote)
- Launcher'ın mağazası web sitesindekiyle aynı; satın alma backend'i gelene kadar butonlar "Yakında"

## 0.5.0 — 5 Aralık 2026
- macOS desteği: Apple Silicon (arm64) ve Intel (x64) için .dmg kurulumları
- GitHub Actions ile Windows + macOS otomatik derleme ve release (tek tag ile)
- İçeriden güncelleme artık çalıştığı işletim sistemine uygun dosyayı (.exe / .dmg) seçer
- macOS imzasız dağıtım (sağ tık → Aç ile çalışır)

## 0.4.9 — 5 Aralık 2026
- Singular HUD modu artık launcher'ın İÇİNE gömülü geliyor — "KUR" ağ gerektirmeden profile kurar
- GitHub sürümü yoksa/erişilemezse bile çalışır; sürüm yayınlanmışsa o da yedek yol olarak kalır

## 0.4.8 — 5 Aralık 2026
- Kendi oyun içi modumuz "Singular HUD" (FPS, koordinatlar, CPS, zoom) — Oyun içi modlar sayfasından tek tıkla Fabric profiline kurulur
- Mod, GitHub sürümünden otomatik indirilir; kullanıcı elle jar kopyalamaz
- Mod kaynak kodu + GitHub Actions ile otomatik derleme ayrı projede (singular-ingame-mod)

## 0.4.7 — 5 Aralık 2026
- Yeni "Oyun içi modlar" bölümü (Lunar tarzı): FPS, CPS, Keystrokes, Armor HUD, Koordinatlar, Ping, Zoom, Toggle Sprint, Minimap, Mod Menüsü, Sodium
- Her özellik tek tıkla gerçek bir Fabric modu olarak profile kurulur (Modrinth)
- Kategori filtreleri (HUD / Mekanik / Harita / Araçlar) ve kurulu durumu göstergesi

## 0.4.6 — 5 Aralık 2026
- Lunar tarzı yeni arayüz: sol ikon şeridi (hover ipuçlarıyla)
- Her sayfada altta sabit büyük OYNA çubuğu — profil seçici ve canlı durum çubuğuyla
- Ana ekran yeniden düzenlendi: öne çıkan haber kartı ve hızlı eylemler
- Seçili profil artık ana ekran ile launch çubuğu arasında paylaşılıyor

## 0.4.5 — 4 Aralık 2026
- Mod / Shader / Resource Pack tarayıcısı: Modrinth ve CurseForge'dan arama ve tek tıkla kurma; Modrinth modlarında bağımlılıklar otomatik kurulur
- Mod yükleyiciler: profile Fabric veya Quilt kurma (otomatik); Forge/NeoForge yakında
- Modpack Manager: .mrpack ve CurseForge .zip içe aktarma; tarayıcıdan modpack kurma
- İçeriden güncelleme: yeni sürüm çıkınca launcher içinden indirip kurma
- Tema seçimi: 8 tema (Nova, Okyanus, Orman, Gün Batımı, Gül, Kor, Gece Mavisi, Aydınlık)
- Animasyonlu açılış ekranı ve West tarzı kurulum/yükleme ekranı
- Discord ve Microsoft kimlikleri gömüldü

## 0.4.4 — 4 Aralık 2026
- Microsoft girişi etkinleştirildi: Azure uygulama kimliği launcher'a gömüldü; kullanıcılar doğrudan Microsoft ile giriş yapabilir

## 0.4.3 — 2 Aralık 2026
- Tek tıklamalı kurulum: "Bu uygulama kimler için kurulsun?" sayfası kaldırıldı; yönetici izni istemeden kurulur ve bitince launcher açılır
- Azure Client ID kullanıcı arayüzünden kaldırıldı; kimlik geliştirici tarafından `src/core/defaults.ts` içine gömülür

## 0.4.2 — 2 Aralık 2026 (geliştirme)
- Giriş zorunlu: launcher açılınca Microsoft hesabı yoksa önce karşılama ekranında giriş yapılır
- İsteğe bağlı launcher şifresi: ilk girişten sonra sorulur; eklenirse her açılışta kilit ekranı çıkar (scrypt ile saklanır, kilitliyken arka plan hiçbir işlem yapmaz, 5 hatalı denemede bekletme, "Şifremi unuttum" ile sıfırlama)
- Ayarlar → Güvenlik: şifre ekleme, değiştirme, kaldırma
- Discord Rich Presence: Discord'da "Launcher'da" / "Minecraft X oynuyor" ve "Singular Client, Uzaya Çıkıyor!" görünür, oyun süresi sayacıyla
- Daha akıcı arayüz: açılış ekranı, sayfa ve pencere geçişleri, düğme ve kart animasyonları, indirme çubuğunda parıltı

## 0.4.1 — 2 Aralık 2026 (geliştirme)
- Dil seçeneği: Türkçe ve English. Ayarlar → Genel → Dil; değişiklik anında uygulanır ve kaydedilir
- Çekirdekten gelen hata mesajları seçili dile çevrilir (hata koduna göre)
- Çeviri kapsamı testleri: eksik çeviri veya yer tutucu uyuşmazlığı `npm test`'i başarısız yapar

## 0.4.0 — 2 Aralık 2026 (geliştirme)
- Minecraft kurulumu: istemci, kütüphaneler (kurallara göre), asset'ler, eski "virtual" asset düzeni, natives çıkarma
- Java: sistemdeki Java'ları otomatik bulma, eksikse Mojang resmî runtime'ını indirme
- Minecraft başlatma: modern ve eski argüman biçimi, RAM/JVM/çözünürlük/tam ekran, canlı oyun günlüğü (token gizli), oyun süresi takibi
- Profiller: oluştur, düzenle, kopyala, sil, klasörü aç; her profile ayrı oyun klasörü

## 0.3.0
- Microsoft hesabı (device code akışı), çoklu hesap, hesap değiştirme, skin görüntüleme, şifreli token saklama

## 0.2.0
- Mojang sürüm listesi (Release / Snapshot / Beta / Alpha), çevrimdışı önbellek
- Download Manager: gerçek ilerleme, hız, kalan süre, duraklat/devam (HTTP Range), iptal, tekrar dene, SHA1 doğrulama

## 0.1.0
- SINGULAR CLIENT arayüzü, logo ve ikon, mor koyu tema, güvenli IPC, kalıcı ayarlar
