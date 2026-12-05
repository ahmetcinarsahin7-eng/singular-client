import { useEffect, useMemo, useRef, useState } from 'react';
import type { ContentItem, ContentKind, ContentSource, Profile } from '../../shared/types';
import { api } from '../api';
import { Spinner } from '../components';
import { Icon } from '../icons';
import { fmtCount, useNova } from '../state';
import { t } from '../i18n';
import { loaderLabel } from './loaderLabels';

const KIND_META: Record<ContentKind, { title: string; folder: string; icon: keyof typeof Icon }> = {
  mod: { title: 'Modlar', folder: 'mods', icon: 'puzzle' },
  shader: { title: "Shader'lar", folder: 'shaderpacks', icon: 'sun' },
  resourcepack: { title: 'Resource Pack', folder: 'resourcepacks', icon: 'image' },
  modpack: { title: "Modpack'ler", folder: '', icon: 'box' },
};

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => { const h = setTimeout(() => setD(v), ms); return () => clearTimeout(h); }, [v, ms]);
  return d;
}

export function ContentBrowser({ kind }: { kind: ContentKind }) {
  const { profiles, run, reload, toast, go } = useNova();
  const meta = KIND_META[kind];
  const isModpack = kind === 'modpack';

  const [profileId, setProfileId] = useState<string>(() => localStorage.getItem('nova:lastProfile') ?? '');
  const profile = profiles.find((p) => p.id === profileId) ?? profiles[0];
  const [source, setSource] = useState<ContentSource>('modrinth');
  const [cfEnabled, setCfEnabled] = useState(false);
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 350);
  const [items, setItems] = useState<ContentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [busyId, setBusyId] = useState<string>();
  const [installedFiles, setInstalledFiles] = useState<Set<string>>(new Set());
  const reqId = useRef(0);

  useEffect(() => { api.isCurseforgeEnabled().then(setCfEnabled); }, []);
  // Which of this kind are already installed in the selected profile (to show "Kuruldu").
  useEffect(() => {
    if (isModpack || !profile) { setInstalledFiles(new Set()); return; }
    api.listContent(profile.id).then((list) => setInstalledFiles(new Set(list.filter((c) => c.kind === kind).map((c) => c.projectId + '@' + c.source)))).catch(() => {});
  }, [profile?.id, kind, isModpack]);

  const gameVersion = !isModpack ? profile?.versionId : undefined;
  const loader = kind === 'mod' && profile && profile.loader.type !== 'vanilla' ? profile.loader.type : undefined;

  useEffect(() => { setOffset(0); }, [dq, source, kind, gameVersion, loader]);
  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true); setError(undefined);
    api.searchContent(source, { q: dq, kind, gameVersion, loader, sort: dq ? 'relevance' : 'downloads', offset, limit: 30 })
      .then((r) => { if (id !== reqId.current) return; setItems((prev) => offset === 0 ? r.items : [...prev, ...r.items]); setTotal(r.total); setLoading(false); })
      .catch((e) => { if (id !== reqId.current) return; setError(e.message); setLoading(false); });
  }, [dq, source, kind, gameVersion, loader, offset]);

  const install = async (item: ContentItem) => {
    setBusyId(item.id);
    if (isModpack) {
      const p = await run(() => api.installModpackFromBrowser(item), t('{name} içe aktarıldı.', { name: item.title }));
      if (p) { await reload(); go('profiles'); }
    } else if (profile) {
      const r = await run(() => api.installContent(profile.id, item));
      if (r) {
        toast(r.skipped.length ? t('{name} kuruldu ({n} bağımlılık atlandı).', { name: item.title, n: r.skipped.length }) : t('{name} kuruldu.', { name: item.title }), 'ok');
        setInstalledFiles((s) => new Set(s).add(item.id + '@' + item.source));
      }
    }
    setBusyId(undefined);
  };

  const needsLoader = kind === 'mod' && profile && profile.loader.type === 'vanilla';

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t(meta.title)}</h1><p>{isModpack ? t('Hazır modpack’leri bul ve tek tıkla kur.') : t('Modrinth ve CurseForge’dan içerik ara ve profiline kur.')}</p></div>
      </div>

      <div className="browser-head">
        {!isModpack && (
          <select className="select" style={{ width: 220 }} value={profile?.id ?? ''} onChange={(e) => { setProfileId(e.target.value); }}>
            {profiles.length === 0 && <option>{t('Önce profil oluşturun')}</option>}
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.versionId}{p.loader.type !== 'vanilla' ? ` · ${loaderLabel(p.loader.type)}` : ''}</option>)}
          </select>
        )}
        <div className="src-tabs">
          <button className={`tab ${source === 'modrinth' ? 'active' : ''}`} onClick={() => setSource('modrinth')}>Modrinth</button>
          <button className={`tab ${source === 'curseforge' ? 'active' : ''}`} onClick={() => { if (cfEnabled) setSource('curseforge'); else go('settings'); }} title={cfEnabled ? '' : t('CurseForge için Ayarlar’dan API anahtarı girin')}>CurseForge{!cfEnabled ? ' 🔒' : ''}</button>
        </div>
        <div className="search-box">
          <Icon.search />
          <input className="input" placeholder={t('Ara…')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {needsLoader && (
        <div className="alert warn" style={{ marginBottom: 14 }}><Icon.alert />
          <div>{t('Bu profil Vanilla. Mod kurmak için önce Fabric veya Quilt ekleyin.')} <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => go('profiles')}>{t('Profili düzenle')}</button></div>
        </div>
      )}
      {error && <div className="alert err" style={{ marginBottom: 14 }}><Icon.alert /><div>{error}</div></div>}

      <div className="content-grid">
        {items.map((item) => {
          const installed = installedFiles.has(item.id + '@' + item.source);
          return (
            <div className="content-card" key={item.source + item.id}>
              <div className="top">
                {item.iconUrl ? <img className="content-icon" src={item.iconUrl} alt="" loading="lazy" /> : <div className="content-icon ph"><Icon.box /></div>}
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="title ellipsis">{item.title}</div>
                  <div className="author ellipsis">{item.author && `${item.author} · `}{item.source === 'modrinth' ? 'Modrinth' : 'CurseForge'}</div>
                </div>
              </div>
              <div className="desc">{item.summary}</div>
              <div className="meta">
                <span className="badge"><Icon.download className="" /> {fmtCount(item.downloads)}</span>
                {item.loaders.slice(0, 2).map((l) => <span key={l} className="badge accent">{l}</span>)}
                {item.gameVersions[0] && <span className="badge">{item.gameVersions[0]}</span>}
                <span className="grow" />
              </div>
              <div className="actions">
                {isModpack ? (
                  <button className="btn sm primary grow" disabled={busyId === item.id} onClick={() => install(item)}>{busyId === item.id ? <Spinner /> : <Icon.download />} {t('Kur')}</button>
                ) : installed ? (
                  <button className="btn sm grow" disabled><Icon.check /> {t('Kuruldu')}</button>
                ) : (
                  <button className="btn sm primary grow" disabled={busyId === item.id || !!needsLoader || !profile} onClick={() => install(item)}>{busyId === item.id ? <Spinner /> : <Icon.download />} {t('Kur')}</button>
                )}
                <button className="btn sm icon" title={t('Sayfayı aç')} onClick={() => run(() => api.openExternal(item.url))}><Icon.external /></button>
              </div>
            </div>
          );
        })}
      </div>

      {loading && <div className="row muted" style={{ justifyContent: 'center', padding: 24 }}><Spinner /> {t('Yükleniyor…')}</div>}
      {!loading && items.length === 0 && !error && <div className="empty"><Icon.search /><div>{t('Sonuç yok.')}</div></div>}
      {!loading && items.length < total && (
        <div style={{ textAlign: 'center', marginTop: 16 }}><button className="btn" onClick={() => setOffset(items.length)}>{t('Daha fazla göster')}</button></div>
      )}
    </div>
  );
}
