# SINGULAR CLIENT — Durum ve Devir Notları

Son güncelleme: 2 Aralık 2026 · Sürüm **0.5.6**

Yeni oturumda: önce bu dosyayı ve `docs/PLAN.md`'yi okuyun, `npm test` çalıştırın, sonra "Sıradaki iş" bölümünden devam edin. Baştan yazmayın.

## Aşamalar

| Aşama | Durum | Not |
|---|---|---|
| A. Planlama | ✅ | `docs/PLAN.md` |
| v0.1 Arayüz, tema, logo, RPC, ayar deposu | ✅ | Tarayıcıda tüm sayfalar gezildi, konsol hatası yok |
| v0.2 Sürüm sistemi + Download Manager | ✅ | Mojang manifest, çevrimdışı önbellek, SHA1, Range ile devam |
| v0.3 Microsoft hesap sistemi | ✅ kod / ⚠️ canlı test yok | Zincir sahte sunucuya karşı test edildi; gerçek Microsoft'a karşı denenmedi |
| v0.4 Kurulum + Java + başlatma + profiller | ✅ kod / ⚠️ gerçek Minecraft ile test yok | Uçtan uca test, Mojang biçiminde sunucu ve gerçek bir Java süreciyle yapıldı |
| v0.5 Loader'lar + Modrinth + CurseForge | ⏳ sıradaki | |
| v0.6 Modpack Manager | ⏳ | |
| v0.7 Shader + Resource Pack | ⏳ | |
| v0.8 Singular Fabric modu (21 HUD modu) | ⏳ | Ayrı Gradle projesi (`mod/`) |
| v0.9 HUD Editor | ⏳ | Discord Rich Presence v0.4.2'de öne alındı ✅ (sahte Discord'a karşı test edildi; gerçek Discord'da denenmedi) |
| v1.0 Otomatik güncelleme, onarım, imzalı .exe | ⏳ | |

## Gerçek kullanım testleri (Protokol D)

| Senaryo | Sonuç |
|---|---|
| Microsoft hesabıyla giriş | ⚠️ Protokol testi geçti (device code → XBL → XSTS → MC, hata eşlemeleri). **Gerçek hesapla denenmedi**: onaylı Azure Client ID gerekiyor. |
| Farklı sürümler indirilebiliyor mu | ⚠️ Kurulum, Mojang biçimindeki JSON/asset/kütüphane/natives ile test edildi (modern + eski native düzeni). **Gerçek Mojang sunucularından indirme bu ortamda denenemedi** (ağ kısıtı). |
| Minecraft başlatma | ⚠️ Argüman üretimi, Java süreci, günlük, oyun süresi uçtan uca test edildi (gerçek `java`, stub istemci jar). **Gerçek Minecraft istemcisi başlatılmadı.** |
| Fabric/Forge/NeoForge/Quilt | ❌ v0.5 |
| Modrinth / CurseForge indirme | ❌ v0.5 |
| Modpack | ❌ v0.6 |
| Shader / Resource Pack | ❌ v0.7 |
| Profiller bağımsız mı | ✅ Ayrı `gameDir`, ayrı RAM/Java/JVM/çözünürlük |
| Oyun içi modlar / HUD Editor | ❌ v0.8 / v0.9 |
| Yeniden açılınca ayarlar korunuyor mu | ✅ Testte servis yeniden oluşturularak doğrulandı |

**İlk iş (kullanıcının Windows makinesinde):** `npm install && npm start`, Azure Client ID gir, hesap ekle, 1.21.x ve 1.8.9 profilleriyle oyna. Bu, ⚠️ satırlarını ✅ yapacak gerçek testtir.

## Otomatik testler — `npm test` (31/31)

- `download.test.ts` — SHA1 doğrulama, var olan dosyayı atlama, geçici hatalarda tekrar, 404'te tekrar yok, duraklat/devam (Range), iptal, başarısız işi yeniden deneme
- `versions.test.ts` — kurallar (os/arch/version/feature), maven yolları, `inheritsFrom` birleştirme, manifest + çevrimdışı önbellek
- `launch.test.ts` — eski argüman biçimi, ZIP okuyucu, natives çıkarma, zip-slip koruması, **uçtan uca kurulum + başlatma**
- `i18n.test.ts` — her arayüz metninin ve her çekirdek hata kodunun İngilizce karşılığı, yer tutucu uyumu
- `lock.test.ts` — şifre hash, kilit, RPC koruması, deneme sınırı, sıfırlama
- `discord.test.ts` — Discord IPC el sıkışma, durum metni, ayarla açma/kapama, sonradan bağlanma
- `auth.test.ts` — Microsoft zinciri, Türkçe hata mesajları, tokenların şifreli saklanması

## Bilinen sınırlar / teknik borç

- Arayüz (renderer) bu oturumda `@types/react` olmadan derlendi; tip kontrolü kullanıcı makinesinde `npm run typecheck` ile yapılmalı. Main/preload/çekirdek tip kontrolünden geçti.
- `electron-builder` ile .exe üretimi bu ortamda yapılamadı (Electron indirilemedi). `npm run dist` Windows'ta çalıştırılmalı. Kod imzalama sertifikası yok → SmartScreen uyarısı.
- Ayarlar JSON'da; SQLite istatistik/önbellek için v0.5+'ta.
- Arayüz Türkçe + English (v0.4.1). Yeni eklenen her `t('…')` metni için `locales/en.ts`'e çeviri eklenmeli; test bunu zorunlu kılıyor.

## Web sitesi entegrasyonu

Resmi site ayrı depoda (`nova-website`). `npm run publish` kurulum dosyasını siteye yükler; site boyut ve SHA-256'yı kendisi hesaplar. v1.0 otomatik güncelleyici `GET <site>/api/releases/latest` kullanacak.

## Sıradaki iş (v0.5)

1. `src/core/loaders/` — Fabric & Quilt (meta API'den profil JSON → `versions/<id>/<id>.json`, `inheritsFrom` zaten destekleniyor), NeoForge & Forge (installer jar + processors).
2. `src/core/platforms/modrinth.ts`, `curseforge.ts` — arama, sürüm/yükleyici filtresi, bağımlılık çözümü, indirme (DownloadManager + SHA1/SHA512).
3. Profil `loader` alanının kilidini aç (`service.updateProfile` şu an vanilla dışını reddediyor).
4. `Mods` sayfası (şu an `Roadmap` yer tutucusu).
