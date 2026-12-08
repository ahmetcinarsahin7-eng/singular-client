# SINGULAR CLIENT

Minecraft: Java Edition için launcher ve (yakında) oyun içi istemci. Electron + React + TypeScript.

> **Durum: v0.5.6 (geliştirme sürümü).** Sürüm sistemi, indirme yöneticisi, Microsoft hesabı, Java yönetimi, kurulum ve Minecraft başlatma kodlandı ve testlerden geçti. Modlar, modpack'ler, shader'lar, oyun içi modlar ve HUD Editor sonraki aşamalarda. Ayrıntılar: [`docs/STATUS.md`](docs/STATUS.md), mimari: [`docs/PLAN.md`](docs/PLAN.md).

## Gereksinimler

- Windows 10 veya 11 (x64)
- [Node.js 20+](https://nodejs.org) (yalnızca geliştirme/derleme için)
- Microsoft girişi için bir **Azure uygulama (client) ID** — aşağıya bakın
- Java gerekmez: Singular, her Minecraft sürümünün istediği Java'yı Mojang'ın resmî runtime'ından indirir.

## Kurulum ve çalıştırma

```powershell
npm install
npm start            # derler ve Electron'da açar
```

| Komut | Ne yapar |
|---|---|
| `npm start` | Geliştirme modunda uygulamayı açar |
| `npm test` | Birim ve entegrasyon testlerini çalıştırır (31 test) |
| `npm run typecheck` | TypeScript tip kontrolü |
| `npm run dev:web` | Arayüzü tarayıcıda açar (`http://127.0.0.1:5199`), gerçek çekirdekle |
| `npm run dist` | Windows kurulum dosyasını üretir: `release/SingularClient-Setup-<sürüm>.exe` |
| `npm run publish` | Kurulum dosyasını yayınlar: Netlify sitesi için GitHub Releases'e (`GITHUB_REPO`, `GITHUB_TOKEN`) veya kendi sunucunuza (`SINGULAR_SITE_URL`, `PUBLISH_TOKEN`). Notlar CHANGELOG'dan alınır. |

## Microsoft girişi (Azure Client ID)

1. [Azure Portal → App registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) → **New registration**.
2. *Supported account types*: **Personal Microsoft accounts only**.
3. *Authentication* → **Allow public client flows: Yes** (device code akışı için).
4. Uygulama ID'sini `src/core/defaults.ts` dosyasındaki `DEFAULT_MS_CLIENT_ID` alanına yazıp yeniden derleyin. Kullanıcılar bu ayarı görmez.
5. Yeni Azure uygulamalarının Minecraft API'sini kullanabilmesi için Mojang'ın [başvuru formu](https://aka.ms/mce-reviewappid) ile onay alınması gerekir. Onay gelene kadar giriş, Minecraft adımında "uygulama kimliği reddedildi" hatasıyla durur.

Giriş, OAuth 2.0 device code akışıyla yapılır: Singular bir kod gösterir, siz microsoft.com/link sayfasında onaylarsınız. Şifre Singular'a girilmez. Yenileme ve oturum anahtarları Electron `safeStorage` (Windows DPAPI) ile şifrelenir.

## Kullanım

1. **Hesaplar** → *Microsoft hesabı ekle*.
2. **Sürümler** veya **Profiller** → istediğiniz sürümle profil oluşturun.
3. **Ana Sayfa** → profili seçip **OYNA**. İlk açılışta istemci, kütüphaneler, asset'ler ve gerekirse Java indirilir; ilerleme **İndirmeler** sayfasında görünür (duraklat / devam / iptal / tekrar dene).

Her profilin kendi oyun klasörü vardır (`%APPDATA%\SingularClient\instances\…`): modlar, ayarlar ve dünyalar profiller arasında karışmaz. Kütüphaneler ve asset'ler `%APPDATA%\SingularClient\minecraft` altında paylaşılır.

## Discord durumu (Rich Presence)

Discord'da "Singular Client, Uzaya Çıkıyor!" yazısının görünmesi için bir Discord uygulaması gerekir (ücretsiz):
1. [discord.com/developers/applications](https://discord.com/developers/applications) → **New Application** → adını `SINGULAR CLIENT` koyun (arkadaşlarınız "SINGULAR CLIENT oynuyor" görür).
2. **Rich Presence → Art Assets** bölümüne logoyu `logo` adıyla yükleyin (`assets/icon.png` kullanılabilir).
3. **General Information** sayfasındaki **Application ID**'yi kopyalayın ve `src/core/defaults.ts` içindeki `DEFAULT_DISCORD_APP_ID` alanına yazıp yeniden derleyin (herkes için geçerli olur). Ya da yalnızca kendiniz için Ayarlar → Entegrasyonlar'a girin.

Azure Client ID'yi herkese gömmek için de aynı dosyadaki `DEFAULT_MS_CLIENT_ID` kullanılır.

## Dil

Arayüz **Türkçe** ve **English** destekler (Ayarlar → Genel → Dil). Yeni dil eklemek için `src/renderer/locales/en.ts` dosyasını kopyalayıp çevirin ve `src/renderer/i18n.ts` içindeki `LANGUAGES` listesine ekleyin; `npm test` eksik çevirileri gösterir.

## Proje yapısı

```
src/core      Electron'dan bağımsız launcher çekirdeği (test edilebilir)
src/main      Electron main + preload (güvenli IPC)
src/renderer  React arayüzü
src/dev       Tarayıcı geliştirme sunucusu
test/         node:test testleri (yerel HTTP sunucularıyla)
docs/         PLAN.md, STATUS.md
```

## Hata bildirimi

Oyun çıktısı Ana Sayfa'daki **Oyun günlüğü** panelinde görünür (erişim anahtarı gizlenir). Bir sorun bildirirken bu günlüğü ve `Ayarlar → Hakkında` altındaki sürüm bilgisini ekleyin.

---
SINGULAR CLIENT; Mojang Studios veya Microsoft ile bağlantılı değildir. Minecraft, Mojang AB'nin ticari markasıdır.
