import { FormEvent, ReactNode, useEffect, useState } from 'react';
import type { DeviceCodeInfo } from '../shared/types';
import { api } from './api';
import { Alert, Modal, Spinner } from './components';
import { getLang, LANGUAGES, Lang, setLang, t, tCore } from './i18n';
import { Icon } from './icons';
import { useNova } from './state';

/** Full-window card used by the welcome, password and lock screens. */
function GateFrame({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const { settings, setSettings, run } = useNova();
  const change = async (l: Lang) => {
    setLang(l);
    const s = await run(() => api.updateSettings({ language: l }));
    if (s) setSettings(s);
  };
  return (
    <div className="gate">
      <div className="gate-glow" />
      <div className="gate-lang">
        {LANGUAGES.map((l) => (
          <button key={l.code} className={`tab ${(settings?.language ?? getLang()) === l.code ? 'active' : ''}`} onClick={() => change(l.code)}>{l.code.toUpperCase()}</button>
        ))}
      </div>
      <div className={`gate-card ${wide ? 'wide' : ''}`}>
        <img src="logo.svg" alt="" className="gate-logo" />
        {children}
      </div>
    </div>
  );
}

export function Splash() {
  return (
    <div className="gate splash">
      <div className="gate-glow" />
      <svg className="splash-logo" viewBox="0 0 256 256" aria-hidden="true">
        <ellipse className="splash-ring" cx="128" cy="128" rx="96" ry="36" fill="none" stroke="var(--accent-3)" strokeOpacity=".55" strokeWidth="6" transform="rotate(-28 128 128)" />
        <ellipse className="splash-ring2" cx="128" cy="128" rx="104" ry="104" fill="none" stroke="var(--accent)" strokeOpacity=".16" strokeWidth="2" />
        <path d="M128 36 L146 110 L220 128 L146 146 L128 220 L110 146 L36 128 L110 110 Z" fill="var(--accent)" />
        <path d="M128 84 L136 120 L172 128 L136 136 L128 172 L120 136 L84 128 L120 120 Z" fill="#f5f3ff" />
      </svg>
      <div className="brand-name splash-name"><span>SINGULAR</span> CLIENT</div>
      <div className="splash-tag">{t('Rotanı çiz, uzaya doğru.')}</div>
      <div className="splash-loader"><div /></div>
    </div>
  );
}

/** Shown while no Microsoft account is signed in: the launcher can't be used without one. */
export function Welcome() {
  const { run, reload, authEvent, lock } = useNova();
  const [code, setCode] = useState<DeviceCodeInfo>();
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (authEvent?.state === 'success') { setCode(undefined); void reload(); }
  }, [authEvent, reload]);

  const start = async () => {
    setStarting(true);
    const dc = await run(() => api.startMicrosoftLogin());
    setStarting(false);
    if (dc) { setCode(dc); setCopied(false); void run(() => api.openExternal(dc.verificationUri)); }
  };
  const needsId = lock && !lock.hasClientId;

  return (
    <GateFrame>
      <h1 className="gate-title">{t('Singular Client’a hoş geldin')}</h1>
      <p className="gate-sub">{t('Devam etmek için Microsoft hesabınla giriş yap. Şifren SINGULAR’a hiç girilmez; giriş Microsoft’un kendi sayfasında yapılır.')}</p>

      {!code && (
        <button className="btn primary gate-btn" onClick={start} disabled={starting || !!needsId}>
          {starting ? <Spinner /> : <MicrosoftLogo />} {t('Microsoft ile giriş yap')}
        </button>
      )}

      {code && (
        <div className="col gate-code" style={{ gap: 12 }}>
          <div className="muted small">{t('Tarayıcıda açılan sayfaya bu kodu gir:')}</div>
          <div className="device-code">{code.userCode}</div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn sm" onClick={() => { void navigator.clipboard.writeText(code.userCode); setCopied(true); }}>{copied ? <Icon.check /> : <Icon.copy />} {copied ? t('Kopyalandı') : t('Kodu kopyala')}</button>
            <button className="btn sm" onClick={() => run(() => api.openExternal(code.verificationUri))}><Icon.external /> {t('{host} aç', { host: new URL(code.verificationUri).host })}</button>
          </div>
          {authEvent?.state === 'error'
            ? <><Alert kind="err">{tCore(authEvent.message, authEvent.errorCode)}</Alert><button className="btn sm" onClick={start}><Icon.refresh /> {t('Tekrar dene')}</button></>
            : <div className="row muted small" style={{ justifyContent: 'center' }}><Spinner /> {t('Onay bekleniyor…')}</div>}
          <button className="btn ghost sm" onClick={() => { setCode(undefined); void api.cancelMicrosoftLogin(); }}>{t('Vazgeç')}</button>
        </div>
      )}

      {needsId && !code && (
        <div style={{ marginTop: 16, textAlign: 'left' }}>
          <Alert kind="info">{t('Microsoft girişi bu sürümde henüz etkin değil. Etkinleştirildiğinde yeni sürümü sitemizden indirebilirsin.')}</Alert>
        </div>
      )}
    </GateFrame>
  );
}

function PasswordFields({ onSubmit, busy, submitLabel, needCurrent }: { onSubmit(pw: string, current?: string): void; busy: boolean; submitLabel: string; needCurrent?: boolean }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [cur, setCur] = useState('');
  const [show, setShow] = useState(false);
  const short = pw.length > 0 && pw.length < 4;
  const mismatch = pw2.length > 0 && pw !== pw2;
  const submit = (e: FormEvent) => { e.preventDefault(); if (!short && !mismatch && pw.length >= 4) onSubmit(pw, needCurrent ? cur : undefined); };
  return (
    <form className="col" style={{ gap: 10, textAlign: 'left' }} onSubmit={submit}>
      {needCurrent && <div className="field"><label>{t('Mevcut şifre')}</label><input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>}
      <div className="field"><label>{t('Yeni şifre')}</label>
        <div className="row"><input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
          <button type="button" className="btn icon" title={show ? t('Gizle') : t('Göster')} onClick={() => setShow((v) => !v)}>{show ? <Icon.eyeOff /> : <Icon.eye />}</button></div>
        {short && <span className="hint" style={{ color: 'var(--warn)' }}>{t('En az 4 karakter.')}</span>}
      </div>
      <div className="field"><label>{t('Yeni şifre (tekrar)')}</label><input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        {mismatch && <span className="hint" style={{ color: 'var(--warn)' }}>{t('Şifreler eşleşmiyor.')}</span>}
      </div>
      <button className="btn primary" type="submit" disabled={busy || pw.length < 4 || pw !== pw2 || (needCurrent && !cur)}>{busy ? <Spinner /> : <Icon.lock />} {submitLabel}</button>
    </form>
  );
}

/** Asked once, right after the first sign-in. */
export function PasswordPrompt() {
  const { run, refreshLock, accounts } = useNova();
  const [mode, setMode] = useState<'ask' | 'set'>('ask');
  const [busy, setBusy] = useState(false);
  const name = accounts.find((a) => a.active)?.username;
  const set = async (pw: string) => {
    setBusy(true);
    const ok = await run(() => api.setLauncherPassword(pw), t('Şifre eklendi. Launcher her açılışta şifre soracak.'));
    setBusy(false);
    if (ok !== undefined) await refreshLock();
  };
  const skip = async () => { await run(() => api.skipPasswordPrompt()); await refreshLock(); };
  return (
    <GateFrame>
      <div className="gate-check"><Icon.check /></div>
      <h1 className="gate-title">{name ? t('Hoş geldin, {name}!', { name }) : t('Giriş yapıldı!')}</h1>
      {mode === 'ask' ? (
        <>
          <p className="gate-sub">{t('Launcher’a şifre eklemek ister misin? Şifre eklersen Singular Client her açıldığında önce şifreni sorar; bilgisayarı paylaşıyorsan hesabını korur.')}</p>
          <div className="col" style={{ gap: 10 }}>
            <button className="btn primary gate-btn" onClick={() => setMode('set')}><Icon.lock /> {t('Evet, şifre ekle')}</button>
            <button className="btn gate-btn" onClick={skip}>{t('Hayır, şifresiz devam et')}</button>
          </div>
          <p className="dim small" style={{ marginTop: 14 }}>{t('Bunu daha sonra Ayarlar → Güvenlik bölümünden değiştirebilirsin.')}</p>
        </>
      ) : (
        <>
          <p className="gate-sub">{t('Launcher şifreni belirle. Bu şifre yalnızca bu bilgisayarda, Singular Client’ı açmak için kullanılır.')}</p>
          <PasswordFields onSubmit={set} busy={busy} submitLabel={t('Şifreyi kaydet')} />
          <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setMode('ask')}>{t('Geri')}</button>
        </>
      )}
    </GateFrame>
  );
}

export function LockScreen() {
  const { lock, refreshLock, reload, run } = useNova();
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [shake, setShake] = useState(0);
  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(undefined);
    try {
      await api.unlock(pw);
      await refreshLock();
      await reload();
    } catch (err: any) {
      setError(tCore(err.message, err.code)); setPw(''); setShake((n) => n + 1);
      await refreshLock();
    }
    setBusy(false);
  };
  return (
    <GateFrame>
      <div className="gate-check lock"><Icon.lock /></div>
      <h1 className="gate-title">{t('Singular Client kilitli')}</h1>
      <p className="gate-sub">{t('Devam etmek için launcher şifreni gir.')}</p>
      <form className="col" style={{ gap: 10 }} onSubmit={unlock} key={shake}>
        <input className={`input gate-input ${shake ? 'shake' : ''}`} type="password" autoFocus autoComplete="current-password" placeholder={t('Şifre')} value={pw} onChange={(e) => setPw(e.target.value)} />
        {error && <div className="small" style={{ color: 'var(--err)' }}>{error}</div>}
        {lock && lock.retryAfterSeconds > 0 && <div className="small muted">{t('{n} saniye sonra tekrar deneyebilirsin.', { n: lock.retryAfterSeconds })}</div>}
        <button className="btn primary gate-btn" type="submit" disabled={busy || !pw}>{busy ? <Spinner /> : <Icon.unlock />} {t('Kilidi aç')}</button>
      </form>
      <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setForgot(true)}>{t('Şifremi unuttum')}</button>
      {forgot && (
        <Modal title={t('Şifreni mi unuttun?')} onClose={() => setForgot(false)}
          foot={<><button className="btn ghost" onClick={() => setForgot(false)}>{t('Vazgeç')}</button>
            <button className="btn danger" onClick={async () => { await run(() => api.resetLockAndAccounts()); setForgot(false); await refreshLock(); await reload(); }}>{t('Sıfırla ve tekrar giriş yap')}</button></>}>
          <p className="muted" style={{ margin: 0 }}>{t('Güvenliğin için şifre kurtarılamaz. Sıfırlarsan launcher şifresi ve kayıtlı Microsoft hesapları bu bilgisayardan silinir; Microsoft ile yeniden giriş yaparsın. Profillerin, dünyaların ve modların silinmez.')}</p>
        </Modal>
      )}
    </GateFrame>
  );
}

/** Settings → Security */
export function SecuritySettings() {
  const { lock, refreshLock, run } = useNova();
  const [mode, setMode] = useState<'none' | 'set' | 'change' | 'remove'>('none');
  const [busy, setBusy] = useState(false);
  const [cur, setCur] = useState('');
  if (!lock) return null;
  const done = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true);
    const ok = await run(fn, msg);
    setBusy(false);
    if (ok !== undefined) { setMode('none'); setCur(''); await refreshLock(); }
  };
  return (
    <div style={{ padding: '14px 0' }}>
      <div className="setting" style={{ paddingTop: 0 }}>
        <div className="txt"><b>{t('Launcher şifresi')}</b><span>{lock.enabled ? t('Açık — Singular Client her açılışta şifre sorar.') : t('Kapalı — launcher şifre sormadan açılır.')}</span></div>
        <div className="ctl">
          {lock.enabled
            ? <><button className="btn sm" onClick={() => setMode('change')}>{t('Şifreyi değiştir')}</button><button className="btn sm danger" onClick={() => setMode('remove')}>{t('Kaldır')}</button></>
            : <button className="btn sm primary" onClick={() => setMode('set')}><Icon.lock /> {t('Şifre ekle')}</button>}
        </div>
      </div>
      {mode === 'set' && <div style={{ maxWidth: 380, marginTop: 12 }}><PasswordFields busy={busy} submitLabel={t('Şifreyi kaydet')} onSubmit={(pw) => done(() => api.setLauncherPassword(pw), t('Şifre eklendi.'))} /></div>}
      {mode === 'change' && <div style={{ maxWidth: 380, marginTop: 12 }}><PasswordFields needCurrent busy={busy} submitLabel={t('Şifreyi değiştir')} onSubmit={(pw, c) => done(() => api.setLauncherPassword(pw, c), t('Şifre değiştirildi.'))} /></div>}
      {mode === 'remove' && (
        <form className="row" style={{ maxWidth: 420, marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void done(() => api.setLauncherPassword(null, cur), t('Şifre kaldırıldı.')); }}>
          <input className="input" type="password" autoFocus placeholder={t('Mevcut şifre')} value={cur} onChange={(e) => setCur(e.target.value)} />
          <button className="btn danger" type="submit" disabled={busy || !cur}>{t('Kaldır')}</button>
        </form>
      )}
      {mode !== 'none' && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setMode('none')}>{t('Vazgeç')}</button>}
    </div>
  );
}

function MicrosoftLogo() {
  return (
    <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}
