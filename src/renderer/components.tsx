import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { JavaInstall, Profile, VersionSummary, VersionType } from '../shared/types';
import { api } from './api';
import { Icon } from './icons';
import { useNova } from './state';
import { t, tCore } from './i18n';

export function Modal({ title, sub, children, onClose, foot, width }: { title: string; sub?: ReactNode; children: ReactNode; onClose(): void; foot?: ReactNode; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={width ? { width: `min(${width}px, calc(100vw - 40px))` } : undefined}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow"><h2>{title}</h2>{sub && <div className="muted small">{sub}</div>}</div>
          <button className="btn ghost icon sm" onClick={onClose} aria-label={t('Kapat')}><Icon.x /></button>
        </div>
        <div style={{ marginTop: 18 }}>{children}</div>
        {foot && <div className="foot">{foot}</div>}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange(v: boolean): void; disabled?: boolean }) {
  return (
    <label className="switch" style={disabled ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function Alert({ kind, children }: { kind: 'warn' | 'err' | 'info'; children: ReactNode }) {
  const I = kind === 'info' ? Icon.info : Icon.alert;
  return <div className={`alert ${kind}`}><I /><div>{children}</div></div>;
}

export function Progress({ value, failed }: { value: number; failed?: boolean }) {
  return <div className={`progress ${failed ? 'failed' : ''}`}><div style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} /></div>;
}

export function Spinner() { return <Icon.loader className="spin" />; }

const TYPE_LABEL: Record<VersionType, string> = { release: 'Release', snapshot: 'Snapshot', old_beta: 'Beta', old_alpha: 'Alpha' };
export function VersionBadge({ type }: { type: VersionType }) {
  return <span className={`badge ${type}`}>{TYPE_LABEL[type]}</span>;
}

/** Front view of a Minecraft skin, drawn from the real skin texture. */
export function Skin({ src, scale = 8 }: { src?: string | null; scale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const s = scale;
    if (!src) {
      // No account yet: neutral silhouette.
      ctx.fillStyle = 'rgba(168,85,247,0.25)';
      for (const [x, y, w, h] of [[4, 0, 8, 8], [4, 8, 8, 12], [0, 8, 4, 12], [12, 8, 4, 12], [4, 20, 4, 12], [8, 20, 4, 12]]) ctx.fillRect(x * s, y * s, w * s, h * s);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const legacy = img.height === 32;
      const part = (sx: number, sy: number, w: number, h: number, dx: number, dy: number, flip = false) => {
        ctx.save();
        if (flip) { ctx.translate((dx + w) * s, dy * s); ctx.scale(-1, 1); ctx.drawImage(img, sx, sy, w, h, 0, 0, w * s, h * s); }
        else ctx.drawImage(img, sx, sy, w, h, dx * s, dy * s, w * s, h * s);
        ctx.restore();
      };
      // base layer
      part(8, 8, 8, 8, 4, 0);                 // head
      part(20, 20, 8, 12, 4, 8);              // body
      part(44, 20, 4, 12, 0, 8);              // right arm
      if (legacy) part(44, 20, 4, 12, 12, 8, true); else part(36, 52, 4, 12, 12, 8); // left arm
      part(4, 20, 4, 12, 4, 20);              // right leg
      if (legacy) part(4, 20, 4, 12, 8, 20, true); else part(20, 52, 4, 12, 8, 20); // left leg
      // overlay layer
      part(40, 8, 8, 8, 4, 0);
      if (!legacy) {
        part(20, 36, 8, 12, 4, 8);
        part(44, 36, 4, 12, 0, 8);
        part(52, 52, 4, 12, 12, 8);
        part(4, 36, 4, 12, 4, 20);
        part(4, 52, 4, 12, 8, 20);
      }
    };
    img.src = src;
  }, [src, scale]);
  return <canvas ref={ref} width={16 * scale} height={32 * scale} style={{ imageRendering: 'pixelated', filter: 'drop-shadow(0 18px 24px rgba(0,0,0,.55))' }} />;
}

export function SkinHead({ src, size = 32 }: { src?: string | null; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    if (!src) { ctx.fillStyle = '#2a1d45'; ctx.fillRect(0, 0, size, size); return; }
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 8, 8, 8, 8, 0, 0, size, size); ctx.drawImage(img, 40, 8, 8, 8, 0, 0, size, size); };
    img.src = src;
  }, [src, size]);
  return <canvas ref={ref} width={size} height={size} style={{ borderRadius: 8, imageRendering: 'pixelated', flex: 'none' }} />;
}

/** Skin texture for an account, fetched once through the main process. */
const skinCache = new Map<string, Promise<string | null>>();
export function useSkin(accountId?: string): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!accountId) { setSrc(null); return; }
    if (!skinCache.has(accountId)) skinCache.set(accountId, api.skinDataUrl(accountId).catch(() => null));
    let live = true;
    void skinCache.get(accountId)!.then((s) => { if (live) setSrc(s); });
    return () => { live = false; };
  }, [accountId]);
  return src;
}

// ---------- version picker ----------

export function useVersions() {
  const { run } = useNova();
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [latest, setLatest] = useState<{ release: string; snapshot: string }>();
  const [meta, setMeta] = useState<{ fetchedAt: string; fromCache: boolean }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const load = async (force = false) => {
    setLoading(true); setError(undefined);
    try {
      const l = await api.listVersions(force);
      setVersions(l.versions); setLatest(l.latest); setMeta({ fetchedAt: l.fetchedAt, fromCache: l.fromCache });
    } catch (e: any) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  void run;
  return { versions, latest, meta, loading, error, reload: () => load(true) };
}

export function CreateProfileModal({ onClose, initialVersion }: { onClose(): void; initialVersion?: string }) {
  const { run, reload, go } = useNova();
  const { versions, latest, loading, error } = useVersions();
  const [type, setType] = useState<VersionType>('release');
  const [versionId, setVersionId] = useState(initialVersion ?? '');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!versionId && latest) setVersionId(latest.release); }, [latest, versionId]);
  const list = useMemo(() => versions.filter((v) => v.type === type || v.id === versionId), [versions, type, versionId]);

  const create = async () => {
    setBusy(true);
    const p = await run(() => api.createProfile({ name: name || versionId, versionId }), t('Profil oluşturuldu.'));
    setBusy(false);
    if (p) { await reload(); onClose(); go('profiles'); }
  };
  return (
    <Modal title={t('Yeni profil')} sub={t("Her profilin kendi oyun klasörü, modları, ayarları, Java'sı ve RAM'i olur.")} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>{t('Vazgeç')}</button><button className="btn primary" disabled={!versionId || busy} onClick={create}>{busy ? <Spinner /> : <Icon.plus />} {t('Oluştur')}</button></>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="field"><label>{t('Profil adı')}</label><input className="input" placeholder={versionId || t('Örn. Survival')} value={name} onChange={(e) => setName(e.target.value)} autoFocus /></div>
        <div className="field">
          <label>{t('Minecraft sürümü')}</label>
          <div className="tabs" style={{ alignSelf: 'flex-start' }}>
            {(['release', 'snapshot', 'old_beta', 'old_alpha'] as VersionType[]).map((x) => (
              <button key={x} className={`tab ${type === x ? 'active' : ''}`} onClick={() => setType(x)}>{TYPE_LABEL[x]}</button>
            ))}
          </div>
          {error ? <Alert kind="err">{tCore(error)}</Alert> : (
            <select className="select" value={versionId} onChange={(e) => setVersionId(e.target.value)} disabled={loading}>
              {loading && <option>{t('Yükleniyor…')}</option>}
              {list.map((v) => <option key={v.id} value={v.id}>{v.id}{v.id === latest?.release ? `  (${t('en son')})` : ''}{v.installed ? `  ✓ ${t('kurulu')}` : ''}</option>)}
            </select>
          )}
        </div>
        <div className="field">
          <label>{t('Mod yükleyici')}</label>
          <select className="select" disabled><option>Vanilla</option></select>
          <span className="hint">{t('Profili oluşturduktan sonra düzenleyip Fabric veya Quilt ekleyebilirsin. (Forge/NeoForge yakında)')}</span>
        </div>
      </div>
    </Modal>
  );
}

export function MemoryField({ value, onChange, label = 'RAM' }: { value: number; onChange(v: number): void; label?: string }) {
  return (
    <div className="field">
      <label>{label}: <span style={{ color: 'var(--text)' }}>{(value / 1024).toFixed(1)} GB</span></label>
      <input className="range" type="range" min={1024} max={16384} step={512} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <div className="row dim small"><span>1 GB</span><span className="grow" /><span>16 GB</span></div>
    </div>
  );
}

export function JavaSelect({ value, onChange, placeholder }: { value?: string; onChange(v: string | undefined): void; placeholder: string }) {
  const [list, setList] = useState<JavaInstall[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const scan = async () => { setScanning(true); try { setList(await api.detectJava()); } finally { setScanning(false); } };
  useEffect(() => { void scan(); }, []);
  const known = list?.some((j) => j.path === value);
  return (
    <div className="col">
      <div className="row">
        <select className="select grow" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">{placeholder}</option>
          {list?.map((j) => <option key={j.path} value={j.path}>Java {j.major} ({j.version}) — {j.source === 'mojang-runtime' ? 'Mojang runtime' : j.path}</option>)}
          {value && !known && <option value={value}>{value}</option>}
        </select>
        <button className="btn icon" title={t('Yeniden tara')} onClick={scan} disabled={scanning}>{scanning ? <Spinner /> : <Icon.refresh />}</button>
      </div>
      <input className="input mono small" placeholder={t('veya java.exe yolunu yapıştırın')} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} />
      {list && list.length === 0 && <span className="dim small">{t("Sistemde Java bulunamadı. Sorun değil: Singular gereken sürümü Mojang'ın resmî runtime'ından otomatik indirir.")}</span>}
    </div>
  );
}

export function ProfileEditor({ profile, onClose }: { profile: Profile; onClose(): void }) {
  const { run, reload, settings } = useNova();
  const { versions } = useVersions();
  const [p, setP] = useState<Profile>(profile);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Profile>) => setP((x) => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    const ok = await run(() => api.updateProfile(p.id, {
      name: p.name, versionId: p.versionId, memoryMb: p.memoryMb, javaPath: p.javaPath ?? '', jvmArgs: p.jvmArgs ?? '', resolution: (p.resolution ?? null) as any,
    }), t('Profil kaydedildi.'));
    setBusy(false);
    if (ok) { await reload(); onClose(); }
  };
  const res = p.resolution;
  return (
    <Modal title={t('Profili düzenle')} sub={<span className="mono">{p.gameDir}</span>} onClose={onClose} width={640}
      foot={<><button className="btn ghost" onClick={onClose}>{t('Vazgeç')}</button><button className="btn primary" onClick={save} disabled={busy}>{busy ? <Spinner /> : <Icon.check />} {t('Kaydet')}</button></>}>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div className="field"><label>{t('Ad')}</label><input className="input" value={p.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="field"><label>{t('Sürüm')}</label>
          <select className="select" value={p.versionId} onChange={(e) => set({ versionId: e.target.value })}>
            {!versions.some((v) => v.id === p.versionId) && <option>{p.versionId}</option>}
            {versions.map((v) => <option key={v.id} value={v.id}>{v.id} · {TYPE_LABEL[v.type]}</option>)}
          </select>
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <label>{t('Mod yükleyici')}</label>
          <LoaderPicker profile={p} onChanged={(np) => setP(np)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <MemoryField value={p.memoryMb ?? settings?.defaultMemoryMb ?? 4096} onChange={(v) => set({ memoryMb: v })} label={p.memoryMb ? t('RAM (profile özel)') : t('RAM (varsayılan)')} />
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>Java</label>
          <JavaSelect value={p.javaPath || undefined} onChange={(v) => set({ javaPath: v })} placeholder={t("Otomatik (sürümün istediği Java)")} />
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}><label>{t('JVM argümanları')}</label>
          <input className="input mono small" placeholder={settings?.defaultJvmArgs} value={p.jvmArgs ?? ''} onChange={(e) => set({ jvmArgs: e.target.value || undefined })} />
        </div>
        <div className="field"><label>{t('Çözünürlük')}</label>
          <div className="row">
            <input className="input" type="number" placeholder={t('Genişlik')} value={res?.width ?? ''} onChange={(e) => set({ resolution: { width: Number(e.target.value), height: res?.height ?? 720, fullscreen: res?.fullscreen ?? false } })} />
            <span className="dim">×</span>
            <input className="input" type="number" placeholder={t('Yükseklik')} value={res?.height ?? ''} onChange={(e) => set({ resolution: { width: res?.width ?? 1280, height: Number(e.target.value), fullscreen: res?.fullscreen ?? false } })} />
          </div>
        </div>
        <div className="field"><label>{t('Tam ekran')}</label>
          <div className="row" style={{ height: 38 }}>
            <Switch checked={!!res?.fullscreen} onChange={(v) => set({ resolution: { width: res?.width ?? 1280, height: res?.height ?? 720, fullscreen: v } })} />
            {res && <button className="btn ghost sm" onClick={() => set({ resolution: undefined })}>{t('Oyun varsayılanı')}</button>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Loader selector that installs Fabric/Quilt when picked. Forge/NeoForge are shown as not-yet. */
export function LoaderPicker({ profile, onChanged }: { profile: Profile; onChanged(p: Profile): void }) {
  const { run } = useNova();
  const [busy, setBusy] = useState<string>();
  const LOADERS: { id: Profile['loader']['type']; label: string; ok: boolean }[] = [
    { id: 'vanilla', label: 'Vanilla', ok: true },
    { id: 'fabric', label: 'Fabric', ok: true },
    { id: 'quilt', label: 'Quilt', ok: true },
    { id: 'forge', label: 'Forge', ok: false },
    { id: 'neoforge', label: 'NeoForge', ok: false },
  ];
  const pick = async (id: Profile['loader']['type']) => {
    if (id === profile.loader.type) return;
    setBusy(id);
    const updated = await run(() => api.setProfileLoader(profile.id, id), id === 'vanilla' ? t('Yükleyici kaldırıldı.') : t('{name} kuruldu.', { name: id }));
    setBusy(undefined);
    if (updated) onChanged(updated);
  };
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="loader-pills">
        {LOADERS.map((l) => (
          <button key={l.id} type="button" disabled={!l.ok || !!busy} title={l.ok ? '' : t('Yakında')}
            className={`loader-pill ${profile.loader.type === l.id ? 'active' : ''}`} onClick={() => pick(l.id)}>
            {busy === l.id ? <Spinner /> : l.label}{profile.loader.version && profile.loader.type === l.id ? ` ${profile.loader.version}` : ''}
          </button>
        ))}
      </div>
      <span className="hint">{t('Fabric veya Quilt seçince yükleyici otomatik kurulur. Forge/NeoForge yakında.')}</span>
    </div>
  );
}
