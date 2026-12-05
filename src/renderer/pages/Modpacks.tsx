import { useState } from 'react';
import { api, isElectron } from '../api';
import { Spinner } from '../components';
import { Icon } from '../icons';
import { useNova } from '../state';
import { t } from '../i18n';
import { ContentBrowser } from './Content';

export function Modpacks() {
  const { run, reload, go } = useNova();
  const [importing, setImporting] = useState(false);

  const importFile = async () => {
    setImporting(true);
    const p = await run(() => api.importModpackViaDialog());
    setImporting(false);
    if (p) { await reload(); go('profiles'); }
  };

  return (
    <div>
      <div className="page" style={{ paddingBottom: 0 }}>
        {isElectron && (
          <div className="update-banner" style={{ background: 'var(--panel)' }}>
            <div className="ico"><Icon.box /></div>
            <div className="grow"><div style={{ fontWeight: 700 }}>{t('Elindeki modpack’i içe aktar')}</div><div className="small muted">{t('.mrpack veya CurseForge .zip dosyasından yeni profil oluştur.')}</div></div>
            <button className="btn primary sm" disabled={importing} onClick={importFile}>{importing ? <Spinner /> : <Icon.folder />} {t('Dosyadan içe aktar')}</button>
          </div>
        )}
      </div>
      <ContentBrowser kind="modpack" />
    </div>
  );
}
