import type { DownloadState } from '../../shared/types';
import { api } from '../api';
import { Progress } from '../components';
import { Icon } from '../icons';
import { fmtBytes, fmtDuration, useNova } from '../state';
import { t, tCore } from '../i18n';

const STATE: Record<DownloadState, { label: string; cls: string }> = {
  queued: { label: 'Sırada', cls: '' }, running: { label: 'İndiriliyor', cls: 'accent' }, paused: { label: 'Duraklatıldı', cls: '' },
  completed: { label: 'Tamamlandı', cls: 'ok' }, failed: { label: 'Başarısız', cls: 'err' }, cancelled: { label: 'İptal edildi', cls: '' },
};

export function Downloads() {
  const { downloads, run } = useNova();
  const jobs = [...downloads].reverse();
  const finished = downloads.some((d) => ['completed', 'failed', 'cancelled'].includes(d.state));
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('İndirmeler')}</h1><p>{t('Tüm indirmeler tek kuyrukta. Her dosya SHA1 ile doğrulanır; yarım kalanlar kaldığı yerden devam eder.')}</p></div>
        <span className="spacer" />
        <button className="btn" disabled={!finished} onClick={() => run(() => api.clearFinishedDownloads())}><Icon.trash /> {t('Bitenleri temizle')}</button>
      </div>
      {jobs.length === 0 ? (
        <div className="card empty"><Icon.download /><div>{t('İndirme yok.')}</div><div className="small dim">{t('Bir profil kurduğunuzda veya oynadığınızda indirmeler burada görünür.')}</div></div>
      ) : (
        <div className="col" style={{ gap: 12 }}>
          {jobs.map((j) => {
            const pct = j.totalBytes > 0 ? j.downloadedBytes / j.totalBytes : j.completedFiles / Math.max(1, j.totalFiles);
            const st = STATE[j.state];
            return (
              <div key={j.id} className="card">
                <div className="row">
                  <div className="grow">
                    <div className="row"><b>{j.title}</b><span className={`badge ${st.cls}`}>{t(st.label)}</span></div>
                    <div className="small muted" style={{ marginTop: 4 }}>
                      {t('{a}/{b} dosya', { a: j.completedFiles, b: j.totalFiles })} · {fmtBytes(j.downloadedBytes)} / {fmtBytes(j.totalBytes)} · %{Math.floor(pct * 100)}
                      {j.state === 'running' && <> · {fmtBytes(j.bytesPerSecond)}/s{j.etaSeconds !== null && <> · {t('{d} kaldı', { d: fmtDuration(j.etaSeconds) })}</>}</>}
                    </div>
                  </div>
                  {(j.state === 'running' || j.state === 'queued') && <button className="btn sm" onClick={() => run(() => api.pauseDownload(j.id))}><Icon.pause /> {t('Duraklat')}</button>}
                  {j.state === 'paused' && <button className="btn sm primary" onClick={() => run(() => api.resumeDownload(j.id))}><Icon.play /> {t('Devam et')}</button>}
                  {(j.state === 'failed' || j.state === 'cancelled') && <button className="btn sm" onClick={() => run(() => api.retryDownload(j.id))}><Icon.refresh /> {t('Tekrar dene')}</button>}
                  {['running', 'queued', 'paused', 'failed'].includes(j.state) && <button className="btn sm danger" onClick={() => run(() => api.cancelDownload(j.id))}><Icon.x /> {t('İptal')}</button>}
                </div>
                <div style={{ marginTop: 12 }}><Progress value={pct} failed={j.state === 'failed'} /></div>
                {j.error && <div className="small" style={{ color: 'var(--err)', marginTop: 8 }}>{tCore(j.error)}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
