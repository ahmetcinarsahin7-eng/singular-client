import { useState } from 'react';
import type { Profile } from '../../shared/types';
import { api } from '../api';
import { CreateProfileModal, Modal, ProfileEditor, Spinner, Switch } from '../components';
import { Icon } from '../icons';
import { fmtDuration, fmtRelative, useNova } from '../state';
import { shortVersion } from '../state';
import { t } from '../i18n';

export function Profiles() {
  const { profiles, games, run, reload, settings, go, setSelectedProfileId } = useNova();
  const open = (p: Profile) => { setSelectedProfileId(p.id); go('profile'); };
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Profile>();
  const [deleting, setDeleting] = useState<Profile>();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [installing, setInstalling] = useState<string>();

  const install = async (p: Profile) => {
    setInstalling(p.id);
    await run(() => api.installProfile(p.id), t('{name} kuruldu ve doğrulandı.', { name: p.name }));
    setInstalling(undefined);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Profiller')}</h1><p>{t('Her profil ayrı bir oyun klasöründe çalışır: modlar, ayarlar, dünyalar birbirine karışmaz.')}</p></div>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setCreating(true)}><Icon.plus /> {t('Yeni profil')}</button>
      </div>

      {profiles.length === 0 ? (
        <div className="card empty"><Icon.layers /><div>{t('Henüz profil yok.')}</div><div className="small dim" style={{ marginTop: 4 }}>{t('Bir sürüm seçerek ilk profilinizi oluşturun.')}</div>
          <button className="btn primary" style={{ marginTop: 14 }} onClick={() => setCreating(true)}><Icon.plus /> {t('Profil oluştur')}</button></div>
      ) : (
        <div className="profiles">
          {profiles.map((p) => {
            const g = games[p.id];
            return (
              <div key={p.id} className="profile-card">
                <div className="profile-open" role="button" tabIndex={0}
                  title={t('Profili aç')}
                  onClick={() => open(p)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p); } }}>
                  <div className="row">
                    <div className="version-cube">{shortVersion(p.versionId)}</div>
                    <div className="grow">
                      <div className="title ellipsis">{p.name}</div>
                      <div className="dim small">Minecraft {p.versionId} · {p.loader.type === 'vanilla' ? 'Vanilla' : p.loader.type}</div>
                    </div>
                    {g?.state === 'running' && <span className="badge ok">{t('Çalışıyor')}</span>}
                    {g?.state === 'preparing' && <span className="badge accent">{t('Hazırlanıyor')}</span>}
                    <Icon.chevron className="profile-open-chev" />
                  </div>
                  <div className="row small muted" style={{ gap: 16 }}>
                    <span className="row" style={{ gap: 4 }}><Icon.clock className="" /> {fmtDuration(p.totalPlaySeconds)}</span>
                    <span>{fmtRelative(p.lastPlayedAt)}</span>
                    <span>{((p.memoryMb ?? settings?.defaultMemoryMb ?? 0) / 1024).toFixed(1)} GB</span>
                  </div>
                </div>
                <div className="actions">
                  <button className="btn sm primary" disabled={!!g && g.state !== 'exited'} onClick={() => run(() => api.launchProfile(p.id))}><Icon.play /> {t('Oyna')}</button>
                  <button className="btn sm" disabled={installing === p.id} onClick={() => install(p)} title={t('Dosyaları indir ve doğrula')}>{installing === p.id ? <Spinner /> : <Icon.download />} {t('Kur')}</button>
                  <span className="grow" />
                  <button className="btn sm icon" title={t('Düzenle')} onClick={() => setEditing(p)}><Icon.edit /></button>
                  <button className="btn sm icon" title={t('Klasörü aç')} onClick={() => run(() => api.openProfileFolder(p.id))}><Icon.folder /></button>
                  <button className="btn sm icon" title={t('Kopyala')} onClick={async () => { await run(() => api.duplicateProfile(p.id), t('Profil kopyalandı.')); await reload(); }}><Icon.copy /></button>
                  <button className="btn sm icon danger" title={t('Sil')} onClick={() => { setDeleteFiles(false); setDeleting(p); }}><Icon.trash /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {creating && <CreateProfileModal onClose={() => setCreating(false)} />}
      {editing && <ProfileEditor profile={editing} onClose={() => setEditing(undefined)} />}
      {deleting && (
        <Modal title={t('"{name}" silinsin mi?', { name: deleting.name })} onClose={() => setDeleting(undefined)}
          foot={<><button className="btn ghost" onClick={() => setDeleting(undefined)}>{t('Vazgeç')}</button>
            <button className="btn danger" onClick={async () => { await run(() => api.deleteProfile(deleting.id, deleteFiles), t('Profil silindi.')); setDeleting(undefined); await reload(); }}><Icon.trash /> {t('Sil')}</button></>}>
          <div className="setting">
            <div className="txt"><b>{t('Oyun klasörünü de sil')}</b><span className="mono">{deleting.gameDir}</span><br /><span>{t('Dünyalar, modlar ve ayarlar kalıcı olarak silinir. Geri alınamaz.')}</span></div>
            <Switch checked={deleteFiles} onChange={setDeleteFiles} />
          </div>
        </Modal>
      )}
    </div>
  );
}
