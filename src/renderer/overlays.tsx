import { api } from './api';
import { fmtBytes, useNova } from './state';
import { t, tCore } from './i18n';
import { Icon } from './icons';

function LogoMark() {
  return (
    <svg className="loading-logo" viewBox="0 0 256 256" aria-hidden="true">
      <ellipse className="ring" cx="128" cy="128" rx="92" ry="34" fill="none" stroke="var(--accent-3)" strokeOpacity=".6" strokeWidth="6" transform="rotate(-28 128 128)" />
      <path d="M128 36 L146 110 L220 128 L146 146 L128 220 L110 146 L36 128 L110 110 Z" fill="var(--accent)" />
      <path d="M128 84 L136 120 L172 128 L136 136 L128 172 L120 136 L84 128 L120 120 Z" fill="#f5f3ff" />
    </svg>
  );
}

/** West-style two-panel loading screen for game preparation and update downloads. */
export function LoadingScreen() {
  const { games, downloads, update, run } = useNova();
  const preparingId = Object.entries(games).find(([, g]) => g.state === 'preparing')?.[0];
  const updating = update?.state === 'downloading';
  if (!preparingId && !updating) return null;

  const job = downloads.find((d) => d.state === 'running' || d.state === 'queued');
  const pct = job && job.totalBytes > 0 ? job.downloadedBytes / job.totalBytes : undefined;
  const title = updating ? t('Güncelleme indiriliyor') : t('Kuruluyor');
  const sub = updating
    ? t('Yeni sürüm iniyor, bitince launcher yeniden başlayacak.')
    : (tCore(preparingId ? games[preparingId].message : '') || t('Singular Client hazırlanıyor, birazdan biter.'));
  const fileLine = job ? `${job.title}${pct !== undefined ? `  ·  ${Math.round(pct * 100)}%  ·  ${fmtBytes(job.bytesPerSecond)}/s` : ''}` : '';

  return (
    <div className="loading">
      <div className="loading-art">
        <LogoMark />
        <div className="loading-brand"><span>SINGULAR</span> CLIENT</div>
      </div>
      <div className="loading-body">
        <div className="loading-title">{title}<span className="dots" /></div>
        <div className="loading-sub">{sub}</div>
        <div className={`loading-bar ${pct === undefined ? 'indet' : ''}`}><div style={{ width: pct !== undefined ? `${Math.round(pct * 100)}%` : undefined }} /></div>
        <div className="loading-file">{fileLine}</div>
        {preparingId && !updating && (
          <button className="btn ghost sm loading-cancel" onClick={() => run(() => api.killGame(preparingId))}>{t('Vazgeç')}</button>
        )}
      </div>
    </div>
  );
}

/** Dismissible banner shown on Home when an update is available. */
export function UpdateBanner() {
  const { update, run, dismissUpdate } = useNova();
  if (!update || (update.state !== 'available' && update.state !== 'ready')) return null;
  const info = update.info;
  return (
    <div className="update-banner">
      <div className="ico"><Icon.download /></div>
      <div className="grow">
        <div style={{ fontWeight: 700 }}>{t('Yeni sürüm hazır: v{v}', { v: info?.version ?? '' })}</div>
        <div className="small muted">{t('Launcher güncellenebilir. İndirip kurmak ister misin?')}</div>
      </div>
      <button className="btn primary sm" onClick={() => run(() => api.downloadAndInstallUpdate())}><Icon.download /> {t('Güncelle')}</button>
      <button className="btn ghost sm icon" onClick={dismissUpdate} aria-label={t('Kapat')}><Icon.x /></button>
    </div>
  );
}
