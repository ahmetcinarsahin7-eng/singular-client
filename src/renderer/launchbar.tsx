import { CreateProfileModal, Progress, Spinner, useSkin, SkinHead } from './components';
import { Icon } from './icons';
import { api } from './api';
import { fmtBytes, shortVersion, useNova } from './state';
import { t, tCore } from './i18n';
import { useState } from 'react';

/**
 * Lunar-style launch bar pinned to the bottom of the shell: profile picker on the
 * left, live status in the middle, the big LAUNCH button on the right. Always visible
 * so the player can start the game from any page.
 */
export function LaunchBar() {
  const { profiles, accounts, games, downloads, run, selectedProfileId, setSelectedProfileId, go } = useNova();
  const active = accounts.find((a) => a.active);
  const skin = useSkin(active?.id);
  const [creating, setCreating] = useState(false);

  const profile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0];
  const game = profile ? games[profile.id] : undefined;
  const preparing = game?.state === 'preparing';
  const running = game?.state === 'running';
  const job = downloads.find((d) => d.state === 'running' || d.state === 'queued' || d.state === 'paused');
  const pct = job ? job.downloadedBytes / Math.max(1, job.totalBytes) : 0;

  const play = async () => {
    if (!profile) return;
    if (running) { await run(() => api.killGame(profile.id)); return; }
    await run(() => api.launchProfile(profile.id));
  };

  return (
    <div className="launchbar">
      <div className="lb-account" onClick={() => go('accounts')} title={active?.username ?? t('Hesap ekle')}>
        <SkinHead src={skin} size={38} />
      </div>

      {profiles.length === 0 ? (
        <div className="lb-info"><div className="lb-title">{t('Henüz profil yok')}</div><div className="lb-sub">{t('Bir Minecraft sürümü seç, Singular gerisini halleder.')}</div></div>
      ) : (
        <label className="lb-picker">
          <span className="lb-pick-label">{t('Profil')}</span>
          <select value={profile?.id} onChange={(e) => setSelectedProfileId(e.target.value)}>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} · {shortVersion(p.versionId)}</option>)}
          </select>
        </label>
      )}

      <div className="lb-status">
        {preparing && (
          <>
            <div className="lb-status-text">{job ? `${job.title} · ${Math.round(pct * 100)}% · ${fmtBytes(job.bytesPerSecond)}/s` : tCore(game?.message)}</div>
            <Progress value={pct} />
          </>
        )}
        {running && <div className="lb-status-text ok"><span className="live-dot" /> {t('Minecraft çalışıyor.')}</div>}
        {!preparing && !running && profile && <div className="lb-status-text dim">{profile.name} · {profile.versionId}</div>}
      </div>

      {profiles.length === 0 ? (
        <button className="launch-btn" onClick={() => setCreating(true)}><Icon.plus /> {t('İlk profilini oluştur')}</button>
      ) : (
        <button className={`launch-btn ${running ? 'running' : ''}`} disabled={preparing || !active} onClick={play}>
          {preparing ? <><Spinner /> {t('HAZIRLANIYOR')}</> : running ? <><Icon.stop /> {t('DURDUR')}</> : <><Icon.play /> {t('OYNA')}</>}
        </button>
      )}
      {creating && <CreateProfileModal onClose={() => setCreating(false)} />}
    </div>
  );
}
