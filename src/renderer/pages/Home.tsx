import { useEffect, useMemo, useRef, useState } from 'react';
import type { NewsItem } from '../../shared/types';
import { api } from '../api';
import { Alert, CreateProfileModal, MemoryField, Spinner, useSkin } from '../components';
import { Skin3D } from '../skin3d';
import { Icon } from '../icons';
import { fmtBytes, fmtDate, fmtDuration, fmtRelative, useNova } from '../state';
import { shortVersion } from '../state';
import { t, tCore } from '../i18n';
import { UpdateBanner } from '../overlays';

const LAST_KEY = 'nova:lastProfile';

export function Home() {
  const { profiles, accounts, games, downloads, logs, run, go, settings, reload, selectedProfileId, setSelectedProfileId } = useNova();
  const active = accounts.find((a) => a.active);
  const skin = useSkin(active?.id);
  const [creating, setCreating] = useState(false);
  const [news, setNews] = useState<NewsItem[] | null>(null);
  const [newsError, setNewsError] = useState<string>();
  const [showLog, setShowLog] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  const profile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0];
  useEffect(() => { if (profile) localStorage.setItem(LAST_KEY, profile.id); }, [profile]);
  useEffect(() => { api.getNews().then(setNews, (e) => setNewsError(e.message)); }, []);

  const game = profile ? games[profile.id] : undefined;
  const preparing = game?.state === 'preparing';
  const activeJobs = downloads.filter((d) => d.state === 'running' || d.state === 'queued' || d.state === 'paused');
  const job = activeJobs[0];
  const lines = profile ? logs[profile.id] ?? [] : [];
  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [lines.length, showLog]);
  useEffect(() => { if (preparing) setShowLog(true); }, [preparing]);

  const totalSeconds = profiles.reduce((s, p) => s + (p.totalPlaySeconds ?? 0), 0);
  const recent = useMemo(() => profiles.filter((p) => p.lastPlayedAt).slice(0, 4), [profiles]);
  const top = useMemo(() => [...profiles].sort((a, b) => b.totalPlaySeconds - a.totalPlaySeconds)[0], [profiles]);
  const featured = news?.[0];

  const [memDraft, setMemDraft] = useState<number>();
  const memTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => setMemDraft(undefined), [profile?.id]);
  const setMemory = (mb: number) => {
    if (!profile) return;
    setMemDraft(mb);
    clearTimeout(memTimer.current);
    memTimer.current = setTimeout(async () => { await run(() => api.updateProfile(profile.id, { memoryMb: mb })); await reload(); }, 400);
  };

  return (
    <div className="page">
      <UpdateBanner />
      <section className="hero">
        <div className="skin-stage"><Skin3D src={skin} /></div>
        <div className="hero-body">
          <div>
            <div className="hero-greet">{active ? t('Tekrar hoş geldin') : 'SINGULAR CLIENT'}</div>
            <h1 className="hero-name">{active?.username ?? t('Hesap eklenmedi')}</h1>
            {!active
              ? <div className="muted" style={{ marginTop: 6 }}>{t('Oynamak için bir Microsoft hesabı ekleyin.')} <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => go('accounts')}><Icon.user /> {t('Hesap ekle')}</button></div>
              : <div className="muted" style={{ marginTop: 6 }}>{profiles.length === 0 ? t('Bir Minecraft sürümü seç, Singular gerisini halleder.') : t('Oynamaya hazırsın — alttaki OYNA düğmesine bas.')}</div>}
          </div>
          <div className="hero-actions">
            {profiles.length === 0
              ? <button className="btn primary" style={{ height: 48, padding: '0 20px' }} onClick={() => setCreating(true)}><Icon.plus /> {t('İlk profilini oluştur')}</button>
              : <>
                  <button className="btn" onClick={() => setCreating(true)}><Icon.plus /> {t('Yeni profil')}</button>
                  <button className="btn" onClick={() => go('mods')}><Icon.puzzle /> {t('Modlar')}</button>
                  <button className="btn" onClick={() => go('versions')}><Icon.cube /> {t('Sürümler')}</button>
                </>}
          </div>
        </div>
      </section>

      {featured && (
        <div className="featured" onClick={() => run(() => api.openExternal(featured.url))}>
          <div className="featured-img" style={featured.imageUrl ? { backgroundImage: `url("${featured.imageUrl}")` } : undefined} />
          <div className="featured-body">
            <div className="featured-kind">{featured.type === 'snapshot' ? 'Snapshot' : t('Öne çıkan')} · {fmtDate(featured.date)}</div>
            <div className="featured-title">{featured.title}</div>
            <div className="featured-cta">{t('Oku')} <Icon.external /></div>
          </div>
        </div>
      )}

      <div className="stats" style={{ marginTop: 16 }}>
        <div className="stat"><div className="v">{fmtDuration(totalSeconds)}</div><div className="k">{t('Toplam oyun süresi')}</div></div>
        <div className="stat"><div className="v">{profiles.length}</div><div className="k">{t('Profiller')}</div></div>
        <div className="stat"><div className="v ellipsis">{top && top.totalPlaySeconds > 0 ? top.name : '—'}</div><div className="k">{t('En çok oynanan')}</div></div>
        <div className="stat" style={{ cursor: 'pointer' }} onClick={() => go('downloads')}>
          <div className="v">{activeJobs.length ? t('{n} etkin', { n: activeJobs.length }) : t('Boşta')}</div>
          <div className="k">{job ? `${job.title} · ${fmtBytes(job.bytesPerSecond)}/s` : t('İndirme durumu')}</div>
        </div>
      </div>

      {(showLog || lines.length > 0) && profile && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="row" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>{t('Oyun günlüğü')} · {profile.name}</h3><span className="grow" />
            <button className="btn ghost sm" onClick={() => setShowLog((v) => !v)}>{showLog ? t('Gizle') : t('Göster')}</button>
          </div>
          {showLog && <div className="console" ref={logRef}>{lines.length === 0 ? <span className="dim">{t('Henüz çıktı yok…')}</span> : lines.map((l, i) => <div key={i} className={l.err ? 'e' : ''}>{l.line}</div>)}</div>}
        </div>
      )}

      <div className="home-grid" style={{ marginTop: 16 }}>
        <div className="card">
          <h3>{t('Minecraft haberleri')}</h3>
          {newsError && <Alert kind="warn">{t('Haberler yüklenemedi:')} {tCore(newsError)}</Alert>}
          {!news && !newsError && <div className="muted row"><Spinner /> {t('Yükleniyor…')}</div>}
          <div className="news">
            {news?.slice(0, 6).map((n) => (
              <div key={n.id} className="news-item" onClick={() => run(() => api.openExternal(n.url))}>
                <div className="img" style={n.imageUrl ? { backgroundImage: `url("${n.imageUrl}")` } : undefined} />
                <div className="t ellipsis">{n.title}</div>
                <div className="d">{n.type === 'snapshot' ? 'Snapshot' : t('Sürüm notları')} · {fmtDate(n.date)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <h3>{t('Son oynananlar')}</h3>
            {recent.length === 0 ? <div className="dim small">{t('Henüz oynanan profil yok.')}</div> : (
              <div className="recent">
                {recent.map((p) => (
                  <div key={p.id} className="recent-item">
                    <div className="version-cube">{shortVersion(p.versionId)}</div>
                    <div className="grow"><div className="ellipsis" style={{ fontWeight: 600 }}>{p.name}</div><div className="dim small">{fmtRelative(p.lastPlayedAt)} · {fmtDuration(p.totalPlaySeconds)}</div></div>
                    <button className="btn sm" onClick={() => setSelectedProfileId(p.id)}>{t('Seç')}</button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <h3>{t('Hızlı ayarlar')}</h3>
            {profile ? (
              <div className="col" style={{ gap: 12 }}>
                <MemoryField value={memDraft ?? profile.memoryMb ?? settings?.defaultMemoryMb ?? 4096} onChange={setMemory} label={`${profile.name} RAM`} />
                <div className="row">
                  <button className="btn sm" onClick={() => run(() => api.openProfileFolder(profile.id))}><Icon.folder /> {t('Oyun klasörü')}</button>
                  <button className="btn sm" onClick={() => go('profiles')}><Icon.edit /> {t('Profil ayarları')}</button>
                </div>
              </div>
            ) : <div className="dim small">{t('Profil oluşturduğunuzda burada görünür.')}</div>}
          </div>
          <div className="card">
            <h3>{t("Son kullanılan modpack'ler")}</h3>
            <div className="dim small">{t('Modpack Manager v0.6 aşamasında ekleniyor.')}</div>
          </div>
        </div>
      </div>
      {creating && <CreateProfileModal onClose={() => setCreating(false)} />}
    </div>
  );
}
