# SINGULAR CLIENT — Mimari ve Geliştirme Planı

Bu belge, kod yazılmadan önce yapılan planlamadır (Protokol Bölüm A). Uygulama ilerledikçe güncellenir; gerçek durum için `docs/STATUS.md` dosyasına bakın.

## 1. Genel mimari

SINGULAR CLIENT iki ayrı yazılımdan oluşur:

1. **Launcher (masaüstü uygulaması)** — Electron + React + TypeScript. Minecraft'ı indirir, kurar, başlatır; hesapları, profilleri, modları, modpack'leri, shader ve resource pack'leri yönetir.
2. **Singular Mod (oyun içi istemci)** — Java ile yazılmış bir Fabric modu. Oyun içi HUD modları (FPS, CPS, Keystrokes…), Client Settings menüsü ve HUD Editor bunun içinde yaşar. Launcher, Singular profili seçildiğinde bu modu otomatik olarak profilin `mods/` klasörüne kopyalar.

```
┌──────────────────────── Electron ────────────────────────┐
│  Renderer (React UI)                                     │
│     │  window.nova.call(method, args) / on(event)        │
│     ▼                                                    │
│  Preload (contextBridge, yalnızca "rpc" + "event")       │
│     │  ipcRenderer.invoke("nova:rpc")                    │
│     ▼                                                    │
│  Main process                                            │
│     └── NovaService  (src/core — Electron'dan bağımsız)  │
│           ├── Store (ayarlar, profiller, hesaplar)       │
│           ├── VersionService  (Mojang manifest)          │
│           ├── DownloadManager (tek kuyruk, SHA1 doğrulama)│
│           ├── Installer       (client, kütüphane, asset) │
│           ├── JavaManager     (tespit + Mojang runtime)  │
│           ├── Launcher        (argüman üretimi, spawn)   │
│           ├── MicrosoftAuth   (device code + XBL + XSTS) │
│           ├── ModPlatforms    (Modrinth, CurseForge) v0.5│
│           ├── Modpacks        (mrpack, CF zip)       v0.6│
│           └── DiscordRPC                             v0.9│
└──────────────────────────────────────────────────────────┘
         │ java -cp … net.minecraft.client.main.Main
         ▼
   Minecraft + Fabric + Singular Mod (Java)
```

**Neden çekirdek TypeScript?** Spec "Java veya Kotlin tabanlı yönetim katmanı" öneriyor. Launcher işleri (HTTP, dosya, süreç başlatma) Node içinde ek bir JVM süreci ve IPC katmanı olmadan yapılabiliyor; bu hem kurulumu hem hata ayıklamayı basitleştiriyor. Java, gerçekten gerektiği yerde, yani oyun içi modda kullanılıyor. Çekirdek `src/core` Electron'a hiç bağımlı değil, bu sayede düz Node ile test edilebiliyor.

**Veritabanı:** Ayarlar/profiller/hesaplar için atomik yazılan JSON (`store.json`) ile başlandı. SQLite, oynama süresi istatistikleri ve mod önbelleği gibi büyüyen veriler için v0.5+ aşamasında eklenecek (Node'un yerleşik `node:sqlite` modülü veya `better-sqlite3`).

## 2. Teknolojiler

| Katman | Teknoloji |
|---|---|
| Masaüstü kabuğu | Electron (Windows 10/11 x64) |
| UI | React 19 + TypeScript, düz CSS (CSS değişkenleri, mor tema) |
| Paketleme | esbuild (renderer/main/preload), electron-builder (NSIS .exe) |
| Çekirdek | TypeScript, Node yerleşik modülleri (fetch, crypto, zlib, child_process) |
| Testler | `node:test` + tsx, yerel HTTP test sunucuları |
| Oyun içi mod | Java 21, Fabric Loader + Fabric API, Gradle + Fabric Loom |
| Token şifreleme | Electron `safeStorage` (Windows'ta DPAPI) |

## 3. Klasör yapısı

```
singular-client/
├─ docs/            PLAN.md, STATUS.md (devir notları)
├─ assets/          logo.svg, icon.png
├─ src/
│  ├─ shared/       UI ve çekirdeğin ortak tipleri, RPC sözleşmesi
│  ├─ core/         Electron'dan bağımsız launcher çekirdeği
│  │  ├─ download/  DownloadManager
│  │  ├─ install/   Installer, JavaManager
│  │  ├─ launch/    argüman üretimi ve süreç başlatma
│  │  ├─ auth/      Microsoft kimlik doğrulama
│  │  └─ service.ts NovaService (RPC metotlarının tamamı)
│  ├─ main/         Electron main + preload
│  ├─ dev/          Tarayıcıda geliştirme sunucusu (aynı NovaService)
│  └─ renderer/     React arayüzü
├─ test/            Birim ve entegrasyon testleri
├─ mod/             (v0.8) Singular Fabric modu — Gradle projesi
└─ build.mjs        esbuild betiği
```

Kullanıcı verisi (Windows): `%APPDATA%\SingularClient\`

```
SingularClient/
├─ store.json            ayarlar, profiller, hesaplar (tokenlar şifreli)
├─ minecraft/            paylaşılan: versions/ libraries/ assets/ runtime/
└─ instances/<profil>/   her profilin AYRI oyun klasörü: mods/ shaderpacks/
                         resourcepacks/ options.txt saves/ …
```

Paylaşılan dosyalar (kütüphaneler, asset'ler) bir kez indirilir; profile özel her şey kendi `instances` klasöründe tutulur. Böylece her sürüm/profilin kendi mod klasörü, ayarları, Java'sı ve RAM'i olur.

## 4. Modüllerin iletişimi

- UI yalnızca `window.nova.call(method, args)` ve `window.nova.on(event, cb)` kullanır. Metot listesi `src/shared/api.ts` içindeki `NovaApi` arayüzünde tanımlıdır; derleyici UI ile çekirdeğin uyumunu denetler.
- Main process tek bir `ipcMain.handle("nova:rpc")` kaydeder ve çağrıyı `NovaService` üzerindeki metoda yönlendirir. Yalnızca `NovaApi` içinde listelenen metotlar çağrılabilir (beyaz liste).
- Çekirdek olayları (`downloads`, `game`, `auth`) bir `EventBus` üzerinden yayınlanır; main bunları `webContents.send` ile UI'a iletir.
- Geliştirme sunucusu (`src/dev/server.ts`) aynı `NovaService`'i HTTP POST `/rpc` + Server-Sent Events ile sunar; böylece arayüz Electron olmadan tarayıcıda gerçek çekirdekle test edilebilir.

## 5. API entegrasyonları

| Servis | Uç nokta | Kullanım |
|---|---|---|
| Mojang manifest | `piston-meta.mojang.com/mc/game/version_manifest_v2.json` | Tüm sürümler (release, snapshot, old_beta, old_alpha) |
| Mojang sürüm JSON | manifest içindeki `url` (SHA1 doğrulamalı) | kütüphaneler, argümanlar, asset index |
| Asset'ler | `resources.download.minecraft.net/<ab>/<hash>` | |
| Java runtime | `launchermeta.mojang.com/v1/products/java-runtime/…/all.json` | Eksik Java'yı Mojang'ın resmî runtime'ı ile indirme |
| Microsoft OAuth | `login.microsoftonline.com/consumers/oauth2/v2.0/devicecode` + `/token` | Device code akışı, `XboxLive.signin offline_access` |
| Xbox Live | `user.auth.xboxlive.com`, `xsts.auth.xboxlive.com` | XBL → XSTS |
| Minecraft Services | `api.minecraftservices.com` | `login_with_xbox`, `entitlements/mcstore`, `minecraft/profile` |
| Fabric / Quilt meta | `meta.fabricmc.net/v2`, `meta.quiltmc.org/v3` | Loader profil JSON'u (v0.5) |
| Forge / NeoForge | `maven.minecraftforge.net`, `maven.neoforged.net` | Installer çalıştırma (v0.5) |
| Modrinth | `api.modrinth.com/v2` | Mod/shader/resourcepack/modpack arama ve indirme (v0.5) |
| CurseForge | `api.curseforge.com/v1` (`x-api-key`) | Kullanıcının kendi anahtarı ile (v0.5) |
| Singular web sitesi | `/api/releases/latest`, `/download/<dosya>` | Otomatik güncelleme (v1.0) ve `npm run publish` ile sürüm yayınlama |
| Discord | Yerel IPC pipe `\\.\pipe\discord-ipc-0` | Rich Presence (v0.9) |

## 6. Aşamalar ve bağımlılıklar

| Sürüm | İçerik | Bağımlı olduğu |
|---|---|---|
| v0.1 | Arayüz kabuğu, tema, logo, RPC, ayarlar deposu | — |
| v0.2 | Sürüm listesi (Mojang), Download Manager | v0.1 |
| v0.3 | Microsoft hesap sistemi, çoklu hesap, skin | v0.1 |
| v0.4 | Kurulum + Java + Minecraft başlatma, profiller | v0.2, v0.3 |
| v0.5 | Fabric/Quilt/Forge/NeoForge kurulumu, Modrinth + CurseForge mod tarayıcı | v0.4 |
| v0.6 | Modpack Manager (mrpack + CF zip içe/dışa aktarma) | v0.5 |
| v0.7 | Shader ve Resource Pack tarayıcıları | v0.5 |
| v0.8 | Singular Fabric modu: 21 HUD modu + Client Settings | v0.5 |
| v0.9 | HUD Editor, Discord Rich Presence, istatistikler | v0.8 |
| v1.0 | Otomatik güncelleme, onarım, uçtan uca test, .exe | hepsi |

## 7. Önceden tespit edilen teknik sorunlar

1. **Microsoft / Minecraft API erişimi:** Yeni Azure uygulamalarının `api.minecraftservices.com`'u kullanabilmesi için Mojang'dan onay alınması gerekiyor. Singular, Azure Client ID'yi Ayarlar'dan alır; onaylı bir ID olmadan giriş Minecraft adımında `403` ile reddedilir ve UI bunu açıkça gösterir.
2. **CurseForge API anahtarı** CurseForge'un şartları gereği kaynak koda gömülemez; kullanıcı kendi anahtarını girer, anahtar şifreli saklanır. Bazı CurseForge modları üçüncü taraf indirmeye kapalıdır (`downloadUrl: null`); bunlar kullanıcıya tarayıcıda açılacak bağlantı olarak gösterilecek.
3. **Eski sürümler:** 1.19 öncesi sürümler LWJGL natives'lerinin jar'dan çıkarılmasını, 1.6 öncesi sürümler "legacy/virtual" asset düzenini gerektirir. İkisi de Installer'da ele alınır.
4. **Forge/NeoForge** kurulumu installer jar'ının "processors" adımlarını çalıştırmayı gerektirir — en karmaşık loader. v0.5'te ayrı modül.
5. **OptiFine** resmî bir indirme API'si sunmaz ve yeniden dağıtımı yasaktır; Shader Browser Iris (Modrinth) üzerinden çalışacak, OptiFine için yalnızca uyumluluk bilgisi ve resmî siteye bağlantı verilecek.
6. **Oyun içi modların sürüm desteği:** Minecraft'ın her ana sürümü farklı render/GUI API'leri kullanır. Singular modu önce güncel sürümleri hedefler (1.21.x, Fabric); eski sürümler (1.8.9 PvP) ayrı bir mod hedefi gerektirir.
7. **Kod imzalama:** İmzasız .exe, Windows SmartScreen uyarısı verir. Bir kod imzalama sertifikası gerekir.
8. **Hile sınırı:** Reach Display, Hit Color gibi modlar yalnızca bilgi gösterir; oyun mekaniğini değiştiren hiçbir özellik eklenmez (sunucu kurallarına uyum).
