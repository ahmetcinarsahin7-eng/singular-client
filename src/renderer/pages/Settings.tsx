import { ReactNode, useEffect, useState } from 'react';
import type { Settings as S, UpdateInfo } from '../../shared/types';
import { api } from '../api';
import { Alert, JavaSelect, MemoryField, Spinner, Switch } from '../components';
import { Icon } from '../icons';
import { useNova } from '../state';
import { LANGUAGES, t } from '../i18n';
import { THEMES } from '../themes';
import { SecuritySettings } from '../gates';

const SECTIONS = [
  ['general', 'Genel'], ['java', 'Java ve performans'], ['folders', 'Klasörler'], ['downloads', 'İndirmeler'],
  ['accounts', 'API anahtarları'], ['security', 'Güvenlik'], ['integrations', 'Entegrasyonlar'], ['updates', 'Güncellemeler'], ['about', 'Hakkında'],
] as const;

function Row({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return <div className="setting"><div className="txt"><b>{t(title)}</b>{desc && <span>{typeof desc === 'string' ? t(desc) : desc}</span>}</div><div className="ctl">{children}</div></div>;
}

export function Settings() {
  const { settings, setSettings, run } = useNova();
  const [section, setSection] = useState<(typeof SECTIONS)[number][0]>('general');
  const [info, setInfo] = useState<{ version: string; platform: string; dataDir: string }>();
  const [cfKey, setCfKey] = useState('');
  const [discordId, setDiscordId] = useState('');
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [upd, setUpd] = useState<UpdateInfo | null | undefined>(undefined); // undefined=not checked, null=up to date
  const checkUpdate = async () => {
    setChecking(true);
    const r = await run(async () => ({ v: await api.checkForUpdate() }));
    if (r) setUpd(r.v);
    setChecking(false);
  };
  const installUpdate = async () => {
    setInstalling(true);
    await run(() => api.downloadAndInstallUpdate());
    setInstalling(false);
  };
  useEffect(() => { if (settings) setDiscordId(settings.discordAppId); }, [settings?.discordAppId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void api.appInfo().then(setInfo); }, []);
  if (!settings) return null;

  const save = async (patch: Partial<S>, ok?: string) => {
    const s = await run(() => api.updateSettings(patch), ok);
    if (s) setSettings(s);
  };

  return (
    <div className="page">
      <div className="page-head"><div><h1>{t('Ayarlar')}</h1><p>{t('Değişiklikler anında kaydedilir ve launcher yeniden açıldığında korunur.')}</p></div></div>
      <div className="settings-nav">
        <div className="side">{SECTIONS.map(([id, label]) => <button key={id} className={`nav-item ${section === id ? 'active' : ''}`} onClick={() => setSection(id)}>{t(label)}</button>)}</div>
        <div className="card">
          {section === 'general' && <>
            <Row title="Dil" desc="Launcher arayüzünün dili. Değişiklik hemen uygulanır.">
              <select className="select" value={settings.language} onChange={(e) => save({ language: e.target.value as S['language'] })}>
                {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
              </select>
            </Row>
            <div style={{ padding: '14px 0' }}>
              <div className="txt" style={{ marginBottom: 10 }}><b style={{ display: 'block' }}>{t('Tema')}</b><span>{t('Launcher renk teması. Anında uygulanır.')}</span></div>
              <div className="theme-grid">
                {THEMES.map((th) => (
                  <button key={th.id} className={`theme-swatch ${settings.theme === th.id ? 'active' : ''}`} onClick={() => save({ theme: th.id })} title={th.name}>
                    <span className="theme-dot" style={{ background: `linear-gradient(135deg, ${th.swatch[0]}, ${th.swatch[1]})` }} />
                    <span className="theme-name">{th.name}</span>
                    {settings.theme === th.id && <Icon.check className="theme-check" />}
                  </button>
                ))}
              </div>
            </div>
            <Row title="Oyun başlayınca launcher'ı küçült"><Switch checked={settings.closeLauncherOnLaunch} onChange={(v) => save({ closeLauncherOnLaunch: v })} /></Row>
            <Row title="Bildirimler" desc="İndirme ve oyun durumu bildirimleri"><Switch checked={settings.notifications} onChange={(v) => save({ notifications: v })} /></Row>
          </>}
          {section === 'java' && <>
            <div className="field" style={{ padding: '14px 0' }}><label>{t('Varsayılan Java')}</label>
              <JavaSelect value={settings.defaultJavaPath} onChange={(v) => save({ defaultJavaPath: v ?? '' })} placeholder={t('Otomatik: her sürüm için doğru Java (gerekirse Mojang runtime indirilir)')} /></div>
            <div style={{ padding: '14px 0' }}><MemoryField value={settings.defaultMemoryMb} onChange={(v) => setSettings({ ...settings, defaultMemoryMb: v })} label={t('Varsayılan RAM')} />
              <button className="btn sm" style={{ marginTop: 8 }} onClick={() => save({ defaultMemoryMb: settings.defaultMemoryMb }, t('RAM kaydedildi.'))}>{t('Kaydet')}</button></div>
            <div className="field" style={{ padding: '14px 0' }}><label>{t('Varsayılan JVM argümanları')}</label>
              <textarea className="input mono small" rows={3} defaultValue={settings.defaultJvmArgs} onBlur={(e) => save({ defaultJvmArgs: e.target.value })} />
              <span className="hint">{t('Profil kendi argümanlarını tanımlamazsa bunlar kullanılır.')}</span></div>
          </>}
          {section === 'folders' && <>
            <div className="field" style={{ padding: '14px 0' }}><label>{t("Minecraft klasörü (sürümler, kütüphaneler, asset'ler)")}</label>
              <input className="input mono small" defaultValue={settings.minecraftDir} onBlur={(e) => e.target.value !== settings.minecraftDir && save({ minecraftDir: e.target.value }, t('Klasör güncellendi.'))} /></div>
            <div className="field" style={{ padding: '14px 0' }}><label>{t('Profil klasörü (yeni profillerin oyun klasörleri)')}</label>
              <input className="input mono small" defaultValue={settings.instancesDir} onBlur={(e) => e.target.value !== settings.instancesDir && save({ instancesDir: e.target.value }, t('Klasör güncellendi.'))} /></div>
          </>}
          {section === 'downloads' && <>
            <Row title="Eşzamanlı indirme" desc={t('Aynı anda {n} dosya', { n: settings.maxConcurrentDownloads })}>
              <input className="range" type="range" min={1} max={32} value={settings.maxConcurrentDownloads} onChange={(e) => save({ maxConcurrentDownloads: Number(e.target.value) })} />
            </Row>
          </>}
          {section === 'accounts' && <>
            <div className="field" style={{ padding: '14px 0' }}>
              <label>{t('CurseForge API anahtarı')} {settings.curseforgeApiKeySet && <span className="badge ok">{t('Kayıtlı')}</span>}</label>
              <div className="row"><input className="input mono small" type="password" placeholder={settings.curseforgeApiKeySet ? '••••••••' : t('console.curseforge.com anahtarınız')} value={cfKey} onChange={(e) => setCfKey(e.target.value)} />
                <button className="btn" disabled={!cfKey} onClick={async () => { await run(() => api.setCurseforgeApiKey(cfKey), t('Anahtar şifreli kaydedildi.')); setCfKey(''); setSettings(await api.getSettings()); }}>{t('Kaydet')}</button>
                {settings.curseforgeApiKeySet && <button className="btn danger" onClick={async () => { await run(() => api.setCurseforgeApiKey(null)); setSettings(await api.getSettings()); }}><Icon.trash /></button>}</div>
              <span className="hint">{t('CurseForge şartları gereği anahtar uygulamaya gömülmez. Mod tarayıcıda v0.5 ile kullanılacak.')}</span>
            </div>
          </>}
          {section === 'integrations' && <>
            <Row title="Discord Rich Presence" desc="Discord profilinde ne oynadığını ve “Singular Client, Uzaya Çıkıyor!” yazısını gösterir."><Switch checked={settings.discordRichPresence} onChange={(v) => save({ discordRichPresence: v })} /></Row>
            <div className="field" style={{ padding: '14px 0' }}>
              <label>{t('Discord uygulama kimliği (Application ID)')}</label>
              <div className="row"><input className="input mono small" placeholder="123456789012345678" value={discordId} onChange={(e) => setDiscordId(e.target.value.replace(/\D/g, ''))} />
                <button className="btn" onClick={() => save({ discordAppId: discordId.trim() }, t('Discord kimliği kaydedildi.'))}>{t('Kaydet')}</button></div>
              <span className="hint">{t('discord.com/developers/applications adresinde bir uygulama oluşturup kimliğini buraya girin. Uygulamanın adı, Discord’da “Oynuyor” yazısının yanında görünür.')}</span>
            </div>
          </>}
          {section === 'updates' && info && <>
            <div className="setting">
              <div className="txt">
                <b>Singular Client v{info.version}</b>
                <span>{upd === undefined ? t('Güncellemeleri kontrol edin.') : upd === null ? t('En son sürümü kullanıyorsunuz.') : t('Yeni sürüm hazır: v{v}', { v: upd.version })}</span>
              </div>
              <div className="ctl">
                {upd ? (
                  <button className="btn primary" disabled={installing} onClick={installUpdate}>{installing ? <><Spinner /> {t('İndiriliyor…')}</> : <><Icon.download /> {t('Güncelle')}</>}</button>
                ) : (
                  <button className="btn" disabled={checking} onClick={checkUpdate}>{checking ? <><Spinner /> {t('Kontrol ediliyor…')}</> : <><Icon.refresh /> {t('Kontrol et')}</>}</button>
                )}
              </div>
            </div>
            <Row title="Otomatik indir" desc="Yeni sürümü arka planda indirir; kurmadan önce yine sorar."><Switch checked={settings.autoUpdate} onChange={(v) => save({ autoUpdate: v })} /></Row>
            {upd?.notes && <div className="field" style={{ paddingTop: 12 }}><label>{t('Sürüm notları')}</label><div className="mono small" style={{ whiteSpace: 'pre-wrap', opacity: 0.85 }}>{upd.notes}</div></div>}
          </>}
          {section === 'security' && <SecuritySettings />}
          {section === 'about' && info && <>
            <Row title="Singular Client" desc={`${t('Sürüm')} ${info.version} · ${info.platform}`}><img src="logo.svg" width={40} alt="" /></Row>
            <Row title="Veri klasörü" desc={<span className="mono">{info.dataDir}</span>}><span /></Row>
            <div style={{ paddingTop: 14 }}><Alert kind="info">{t("Singular Client, Mojang veya Microsoft ile bağlantılı değildir. Minecraft, Mojang AB'nin ticari markasıdır.")}</Alert></div>
          </>}
        </div>
      </div>
    </div>
  );
}
