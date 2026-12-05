import { useMemo, useState } from 'react';
import type { VersionType } from '../../shared/types';
import { Alert, CreateProfileModal, Spinner, useVersions, VersionBadge } from '../components';
import { Icon } from '../icons';
import { fmtDate } from '../state';
import { locale, t, tCore } from '../i18n';

const TABS: { id: VersionType | 'all'; label: string }[] = [
  { id: 'release', label: 'Release' }, { id: 'snapshot', label: 'Snapshot' },
  { id: 'old_beta', label: 'Beta' }, { id: 'old_alpha', label: 'Alpha' }, { id: 'all', label: 'Tümü' as string },
];

export function Versions() {
  const { versions, latest, meta, loading, error, reload } = useVersions();
  const [tab, setTab] = useState<VersionType | 'all'>('release');
  const [q, setQ] = useState('');
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [createFor, setCreateFor] = useState<string>();

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: versions.length };
    for (const v of versions) c[v.type] = (c[v.type] ?? 0) + 1;
    return c;
  }, [versions]);
  const list = useMemo(() => versions.filter((v) =>
    (tab === 'all' || v.type === tab) && (!q || v.id.toLowerCase().includes(q.toLowerCase())) && (!onlyInstalled || v.installed)), [versions, tab, q, onlyInstalled]);

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Minecraft sürümleri')}</h1>
          <p>{t("Mojang'ın resmî sürüm listesi")}{meta && <> · {meta.fromCache ? t('çevrimdışı önbellek') : t('güncel')}, {new Date(meta.fetchedAt).toLocaleString(locale())}</>}</p></div>
        <span className="spacer" />
        <button className="btn" onClick={reload} disabled={loading}>{loading ? <Spinner /> : <Icon.refresh />} {t('Yenile')}</button>
      </div>
      {error && <div style={{ marginBottom: 16 }}><Alert kind="err">{t('Sürüm listesi alınamadı:')} {tCore(error)}</Alert></div>}
      {meta?.fromCache && <div style={{ marginBottom: 16 }}><Alert kind="warn">{t('Mojang sunucusuna ulaşılamadı; son indirilen liste gösteriliyor.')}</Alert></div>}
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="tabs">{TABS.map((x) => <button key={x.id} className={`tab ${tab === x.id ? 'active' : ''}`} onClick={() => setTab(x.id)}>{t(x.label)} <span className="dim small">{counts[x.id] ?? 0}</span></button>)}</div>
        <span className="grow" />
        <label className="row small muted" style={{ cursor: 'pointer' }}><input type="checkbox" checked={onlyInstalled} onChange={(e) => setOnlyInstalled(e.target.checked)} /> {t('Yalnızca kurulu')}</label>
        <div className="row" style={{ width: 260, position: 'relative' }}>
          <Icon.search className="" />
          <input className="input" placeholder={t('Sürüm ara (örn. 1.20)')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="card" style={{ padding: 0, maxHeight: 'calc(100vh - 290px)', overflow: 'auto' }}>
        <table className="table">
          <thead><tr><th>{t('Sürüm')}</th><th>{t('Tür')}</th><th>{t('Yayın tarihi')}</th><th>{t('Durum')}</th><th /></tr></thead>
          <tbody>
            {list.map((v) => (
              <tr key={v.id}>
                <td style={{ fontWeight: 650 }}>{v.id} {v.id === latest?.release && <span className="badge accent">{t('En son release')}</span>} {v.id === latest?.snapshot && v.type === 'snapshot' && <span className="badge accent">{t('En son snapshot')}</span>}</td>
                <td><VersionBadge type={v.type} /></td>
                <td className="muted">{fmtDate(v.releaseTime)}</td>
                <td>{v.installed ? <span className="badge ok"><Icon.check className="" /> {t('Kurulu')}</span> : <span className="dim small">{t('İndirilmedi')}</span>}</td>
                <td style={{ textAlign: 'right' }}><button className="btn sm" onClick={() => setCreateFor(v.id)}><Icon.plus /> {t('Profil oluştur')}</button></td>
              </tr>
            ))}
            {!loading && list.length === 0 && <tr><td colSpan={5} className="empty">{t('Sonuç yok.')}</td></tr>}
          </tbody>
        </table>
      </div>
      {createFor && <CreateProfileModal initialVersion={createFor} onClose={() => setCreateFor(undefined)} />}
    </div>
  );
}
