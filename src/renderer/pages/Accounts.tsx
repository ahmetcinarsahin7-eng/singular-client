import { useEffect, useState } from 'react';
import type { AccountPublic, DeviceCodeInfo } from '../../shared/types';
import { api } from '../api';
import { Alert, Modal, SkinHead, Spinner, useSkin } from '../components';
import { Icon } from '../icons';
import { fmtDate, useNova } from '../state';
import { t, tCore } from '../i18n';

function AccountRow({ a }: { a: AccountPublic }) {
  const { run, reload } = useNova();
  const skin = useSkin(a.id);
  return (
    <div className="list-row">
      <SkinHead src={skin} size={40} />
      <div className="grow">
        <div className="row"><b>{a.username}</b>{a.active && <span className="badge accent">{t('Etkin')}</span>}</div>
        <div className="dim small mono">{a.id} · {t('eklendi')} {fmtDate(a.addedAt)}</div>
      </div>
      {!a.active && <button className="btn sm" onClick={async () => { await run(() => api.setActiveAccount(a.id), t('{name} etkin.', { name: a.username })); await reload(); }}>{t('Bu hesaba geç')}</button>}
      <button className="btn sm danger" onClick={async () => { await run(() => api.removeAccount(a.id), t('Hesap kaldırıldı.')); await reload(); }}><Icon.trash /> {t('Kaldır')}</button>
    </div>
  );
}

export function Accounts() {
  const { accounts, settings, run, authEvent, lock } = useNova();
  const [code, setCode] = useState<DeviceCodeInfo>();
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);
  const noClientId = !settings?.msClientId && !lock?.hasClientId;

  useEffect(() => { if (authEvent?.state === 'success' || authEvent?.state === 'error') setCode((c) => (authEvent.state === 'success' ? undefined : c)); }, [authEvent]);

  const start = async () => {
    setStarting(true);
    const dc = await run(() => api.startMicrosoftLogin());
    setStarting(false);
    if (dc) { setCode(dc); setCopied(false); }
  };
  const close = async () => { setCode(undefined); await api.cancelMicrosoftLogin(); };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Hesaplar')}</h1><p>{t("Microsoft hesabıyla güvenli giriş. Şifreniz Singular'a hiç girilmez; oturum anahtarları Windows'un şifreleme servisiyle (DPAPI) saklanır.")}</p></div>
        <span className="spacer" />
        <button className="btn primary" onClick={start} disabled={starting || noClientId}>{starting ? <Spinner /> : <Icon.plus />} {t('Microsoft hesabı ekle')}</button>
      </div>
      {noClientId && (
        <div style={{ marginBottom: 16 }}>
          <Alert kind="info">
            {t('Microsoft girişi bu sürümde henüz etkin değil. Etkinleştirildiğinde yeni sürümü sitemizden indirebilirsin.')}
          </Alert>
        </div>
      )}
      <div className="card">
        {accounts.length === 0 ? <div className="empty"><Icon.user /><div>{t('Henüz hesap eklenmedi.')}</div></div> : <div className="list">{accounts.map((a) => <AccountRow key={a.id} a={a} />)}</div>}
      </div>

      {code && (
        <Modal title={t('Microsoft ile giriş')} sub={t('Tarayıcıda açılan sayfaya bu kodu girin ve hesabınızla onaylayın.')} onClose={close}
          foot={<button className="btn ghost" onClick={close}>{t('İptal')}</button>}>
          <div className="col" style={{ gap: 14 }}>
            <div className="device-code">{code.userCode}</div>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn" onClick={() => { void navigator.clipboard.writeText(code.userCode); setCopied(true); }}>{copied ? <Icon.check /> : <Icon.copy />} {copied ? t('Kopyalandı') : t('Kodu kopyala')}</button>
              <button className="btn primary" onClick={() => run(() => api.openExternal(code.verificationUri))}><Icon.external /> {t('{host} aç', { host: new URL(code.verificationUri).host })}</button>
            </div>
            {authEvent?.state === 'error'
              ? <Alert kind="err">{tCore(authEvent.message, authEvent.errorCode)}</Alert>
              : <div className="row muted small" style={{ justifyContent: 'center' }}><Spinner /> {t('Onay bekleniyor… (kod {n} dk geçerli)', { n: Math.round(code.expiresIn / 60) })}</div>}
          </div>
        </Modal>
      )}
    </div>
  );
}
