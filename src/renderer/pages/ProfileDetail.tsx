import { useEffect, useState } from 'react';
import type { ContentKind, InstalledContent } from '../../shared/types';
import { api } from '../api';
import { Modal, ProfileEditor, Spinner, Switch } from '../components';
import { Icon } from '../icons';
import { fmtDuration, fmtRelative, shortVersion, useNova } from '../state';
import { t } from '../i18n';
import { loaderLabel } from './loaderLabels';

type Tab = 'content' | 'files' | 'worlds' | 'logs' | 'share';
type Filt = 'all' | ContentKind;

/** West-style full profile page: header + Play + tabs (Content / Files / Worlds / Logs / Share). */
export function ProfileDetail() {
  const { profiles, games, logs, run, reload, go, selectedProfileId } = useNova();
  const profile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0];
  const [tab, setTab] = useState<Tab>('content');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [content, setContent] = useState<InstalledContent[]>([]);
  const [filt, setFilt] = useState<Filt>('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string>();

  const loadContent = () => { if (profile) api.listContent(profile.id).then(setContent).catch(() => {}); };
  useEffect(loadContent, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) {
    return <div className="page"><div className="card empty"><Icon.layers /><div>{t('Profil bulunamadı.')}</div>
      <button className="btn" style={{ marginTop: 12 }} onClick={() => go('profiles')}>{t('Profiller')}</button></div></div>;
  }

  const g = games[profile.id];
  const running = !!g && g.state !== 'exited';

  const remove = async (c: InstalledContent) => {
    setBusy(c.filename);
    await run(() => api.removeContent(profile.id, c.kind, c.filename), t('{name} kaldırıldı.', { name: c.title }));
    setBusy(undefined); loadContent();
  };

  const counts = {
    all: content.length,
    mod: content.filter((c) => c.kind === 'mod').length,
    resourcepack: content.filter((c) => c.kind === 'resourcepack').length,
    shader: content.filter((c) => c.kind === 'shader').length,
  };
  const shown = content.filter((c) => (filt === 'all' || c.kind === filt) && (!q || c.title.toLowerCase().includes(q.toLowerCase())));
  const profLogs = logs[profile.id] ?? [];

  return (
    <div className="page">
      <button className="btn ghost sm pd-back" onClick={() => go('profiles')}><Icon.chevron /> {t('Profiller')}</button>

      <div className="pd-head">
        <div className="pd-icon">{shortVersion(profile.versionId)}</div>
        <div className="grow">
          <h1 className="pd-name">{profile.name}</h1>
          <div className="pd-meta">
            <span>{profile.loader.type === 'vanilla' ? 'Vanilla' : loaderLabel(profile.loader.type)} {profile.versionId}</span>
            <span>· {fmtDuration(profile.totalPlaySeconds)}</span>
            <span>· {t('Son oynama')}: {fmtRelative(profile.lastPlayedAt)}</span>
          </div>
        </div>
        {running
          ? <button className="btn danger" onClick={() => run(() => api.killGame(profile.id))}><Icon.stop /> {t('Durdur')}</button>
          : <button className="btn primary pd-play" onClick={() => run(() => api.launchProfile(profile.id))}><Icon.play /> {t('Oyna')}</button>}
        <button className="btn icon" title={t('Düzenle')} onClick={() => setEditing(true)}><Icon.settings /></button>
        <button className="btn icon" title={t('Klasörü aç')} onClick={() => run(() => api.openProfileFolder(profile.id))}><Icon.folder /></button>
        <button className="btn icon danger" title={t('Sil')} onClick={() => { setDeleteFiles(false); setDeleting(true); }}><Icon.trash /></button>
      </div>

      <div className="pd-tabs">
        {([['content', 'İçerik', 'puzzle'], ['files', 'Dosyalar', 'folder'], ['worlds', 'Dünyalar', 'image'], ['logs', 'Günlükler', 'terminal'], ['share', 'Paylaş', 'external']] as const).map(([id, label, icon]) => {
          const I = Icon[icon];
          return <button key={id} className={`pd-tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}><I /> {t(label)}</button>;
        })}
      </div>

      {tab === 'content' && <>
        <div className="pd-toolbar">
          <div className="pd-search"><Icon.search /><input className="input" placeholder={t('İçerik ara…')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <span className="grow" />
          <button className="btn" onClick={() => go('mods')}><Icon.plus /> {t('İçerik keşfet')}</button>
          <button className="btn icon" title={t('Yenile')} onClick={loadContent}><Icon.refresh /></button>
        </div>
        <div className="pd-chips">
          {([['all', 'Tümü'], ['mod', 'Modlar'], ['resourcepack', 'Resource Pack'], ['shader', 'Shader']] as const).map(([id, label]) =>
            <button key={id} className={`chip ${filt === id ? 'active' : ''}`} onClick={() => setFilt(id)}>{t(label)} <span className="chip-n">{counts[id]}</span></button>)}
        </div>
        {shown.length === 0 ? (
          <div className="card empty"><Icon.puzzle /><div>{content.length === 0 ? t('Bu profilde henüz içerik yok.') : t('Eşleşen içerik yok.')}</div>
            <button className="btn primary" style={{ marginTop: 12 }} onClick={() => go('mods')}><Icon.plus /> {t('İçerik keşfet')}</button></div>
        ) : (
          <div className="pd-list">
            {shown.map((c) => (
              <div className="pd-item" key={c.filename}>
                {c.iconUrl ? <img className="pd-item-icon" src={c.iconUrl} alt="" /> : <div className="pd-item-icon ph"><Icon.puzzle /></div>}
                <div className="grow"><div className="pd-item-title">{c.title}</div><div className="pd-item-sub mono">{c.filename}</div></div>
                <span className="badge">{c.kind}</span>
                <button className="btn icon danger sm" disabled={busy === c.filename} title={t('Sil')} onClick={() => remove(c)}>{busy === c.filename ? <Spinner /> : <Icon.trash />}</button>
              </div>
            ))}
          </div>
        )}
      </>}

      {tab === 'files' && (
        <div className="card"><div className="setting"><div className="txt"><b>{t('Oyun klasörü')}</b><span className="mono">{profile.gameDir}</span></div>
          <button className="btn" onClick={() => run(() => api.openProfileFolder(profile.id))}><Icon.folder /> {t('Klasörü aç')}</button></div></div>
      )}
      {tab === 'worlds' && (
        <div className="card"><div className="setting"><div className="txt"><b>{t('Dünyalar')}</b><span>{t('Dünyalar oyun klasöründeki saves içinde tutulur.')}</span></div>
          <button className="btn" onClick={() => run(() => api.openProfileFolder(profile.id))}><Icon.folder /> {t('Klasörü aç')}</button></div></div>
      )}
      {tab === 'logs' && (
        <div className="card">
          {profLogs.length === 0
            ? <div className="dim small">{t('Henüz günlük yok. Oyunu başlatınca burada görünür.')}</div>
            : <pre className="pd-logs">{profLogs.slice(-400).map((l, i) => <div key={i} className={l.err ? 'err' : ''}>{l.line}</div>)}</pre>}
        </div>
      )}
      {tab === 'share' && (
        <div className="card"><div className="setting"><div className="txt"><b>{t('Paylaş')}</b><span>{t('Profilini kopyalayıp yedekleyebilirsin.')}</span></div>
          <button className="btn" onClick={async () => { await run(() => api.duplicateProfile(profile.id), t('Profil kopyalandı.')); await reload(); }}><Icon.copy /> {t('Profili kopyala')}</button></div></div>
      )}

      {editing && <ProfileEditor profile={profile} onClose={() => { setEditing(false); void reload(); }} />}
      {deleting && (
        <Modal title={t('"{name}" silinsin mi?', { name: profile.name })} onClose={() => setDeleting(false)}
          foot={<><button className="btn ghost" onClick={() => setDeleting(false)}>{t('Vazgeç')}</button>
            <button className="btn danger" onClick={async () => { await run(() => api.deleteProfile(profile.id, deleteFiles), t('Profil silindi.')); setDeleting(false); await reload(); go('profiles'); }}><Icon.trash /> {t('Sil')}</button></>}>
          <div className="setting"><div className="txt"><b>{t('Oyun klasörünü de sil')}</b><span className="mono">{profile.gameDir}</span><br /><span>{t('Dünyalar, modlar ve ayarlar kalıcı olarak silinir. Geri alınamaz.')}</span></div>
            <Switch checked={deleteFiles} onChange={setDeleteFiles} /></div>
        </Modal>
      )}
    </div>
  );
}
