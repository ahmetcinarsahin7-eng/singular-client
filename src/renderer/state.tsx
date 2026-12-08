import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AccountPublic, DownloadJobInfo, LockStatus, NovaEvent, Profile, Settings } from '../shared/types';
import { api, onNovaEvent } from './api';
import { locale, setLang, t, tCore } from './i18n';
import { applyTheme } from './themes';

export type Page = 'home' | 'profiles' | 'profile' | 'versions' | 'mods' | 'ingame' | 'modpacks' | 'shaders' | 'resourcepacks' | 'shop' | 'downloads' | 'accounts' | 'settings';

export interface GameState { state: 'preparing' | 'running' | 'exited'; message?: string; code?: number | null }
interface Toast { id: number; text: string; kind: 'ok' | 'err' | 'info' }

interface Ctx {
  page: Page;
  go(p: Page): void;
  settings?: Settings;
  profiles: Profile[];
  accounts: AccountPublic[];
  downloads: DownloadJobInfo[];
  games: Record<string, GameState>;
  logs: Record<string, { line: string; err: boolean }[]>;
  toasts: Toast[];
  toast(text: string, kind?: Toast['kind']): void;
  /** Run an API action; errors become toasts. */
  run<T>(fn: () => Promise<T>, okText?: string): Promise<T | undefined>;
  reload(): Promise<void>;
  setSettings(s: Settings): void;
  authEvent?: Extract<NovaEvent, { type: 'auth' }>;
  /** Launcher lock / onboarding state; undefined until the first load finishes. */
  lock?: LockStatus;
  refreshLock(): Promise<LockStatus>;
  booted: boolean;
  update?: Extract<NovaEvent, { type: 'update' }>;
  dismissUpdate(): void;
  /** Profile selected in the launch bar; shared across Home and the bar. */
  selectedProfileId: string;
  setSelectedProfileId(id: string): void;
}

const C = createContext<Ctx>(null as any);
export const useNova = () => useContext(C);

const MAX_LOG = 1500;

export function NovaProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<Page>('home');
  const [settings, setSettings] = useState<Settings>();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [accounts, setAccounts] = useState<AccountPublic[]>([]);
  const [downloads, setDownloads] = useState<DownloadJobInfo[]>([]);
  const [games, setGames] = useState<Record<string, GameState>>({});
  const [logs, setLogs] = useState<Ctx['logs']>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [authEvent, setAuthEvent] = useState<Ctx['authEvent']>();
  const toastId = useRef(0);
  const [lock, setLock] = useState<LockStatus>();
  const [booted, setBooted] = useState(false);
  const [update, setUpdate] = useState<Extract<NovaEvent, { type: 'update' }>>();
  const [selectedProfileId, setSelectedProfileIdRaw] = useState<string>(() => localStorage.getItem('nova:lastProfile') ?? '');
  const setSelectedProfileId = useCallback((id: string) => { setSelectedProfileIdRaw(id); try { localStorage.setItem('nova:lastProfile', id); } catch {} }, []);
  const refreshLock = useCallback(async () => { const l = await api.getLockState(); setLock(l); return l; }, []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 7000 : 3500);
  }, []);

  const reload = useCallback(async () => {
    const [s, p, a, d, running] = await Promise.all([api.getSettings(), api.listProfiles(), api.listAccounts(), api.listDownloads(), api.runningGames()]);
    setLang(s.language); setSettings(s); setProfiles(p); setAccounts(a); setDownloads(d);
    setGames((g) => {
      const next = { ...g };
      for (const r of running) next[r.profileId] = { state: 'running' };
      return next;
    });
  }, []);

  const run = useCallback(async <T,>(fn: () => Promise<T>, okText?: string) => {
    try {
      const v = await fn();
      if (okText) toast(okText, 'ok');
      return v;
    } catch (e: any) {
      toast(tCore(e?.message ?? String(e), e?.code), 'err');
      return undefined;
    }
  }, [toast]);

  useEffect(() => {
    // Boot: settings + lock state first; everything else only once unlocked.
    void (async () => {
      const started = Date.now();
      try {
        const [s, l] = await Promise.all([api.getSettings(), api.getLockState()]);
        setLang(s.language); applyTheme(s.theme); setSettings(s); setLock(l);
        if (!l.locked) await reload();
      } catch (e: any) { toast(tCore(e?.message ?? String(e), e?.code), 'err'); }
      // Keep the splash up briefly so the window doesn't flash.
      setTimeout(() => setBooted(true), Math.max(0, 700 - (Date.now() - started)));
    })();
    return onNovaEvent((e) => {
      switch (e.type) {
        case 'downloads': setDownloads(e.jobs); break;
        case 'game-state':
          setGames((g) => ({ ...g, [e.profileId]: { state: e.state, message: e.message, code: e.code } }));
          if (e.state !== 'preparing') void api.listProfiles().then(setProfiles);
          if (e.state === 'exited' && e.message) toast(tCore(e.message, e.errorCode), 'err');
          break;
        case 'game-log':
          setLogs((l) => {
            const arr = [...(l[e.profileId] ?? []), { line: e.line, err: e.stream === 'stderr' }];
            return { ...l, [e.profileId]: arr.length > MAX_LOG ? arr.slice(-MAX_LOG) : arr };
          });
          break;
        case 'update':
          setUpdate(e.state === 'none' ? undefined : e);
          if (e.state === 'error' && e.message) toast(e.message, 'err');
          break;
        case 'auth':
          setAuthEvent(e);
          if (e.state === 'success') { void api.listAccounts().then(setAccounts); toast(t('{name} hesabı eklendi.', { name: e.account?.username ?? '' }), 'ok'); }
          break;
      }
    });
  }, [reload, run, toast]);

  const applySettings = useCallback((s: Settings) => { setLang(s.language); applyTheme(s.theme); setSettings(s); }, []);
  const value = useMemo<Ctx>(() => ({
    page, go: setPage, settings, profiles, accounts, downloads, games, logs, toasts, toast, run, reload, setSettings: applySettings, authEvent, lock, refreshLock, booted, update, dismissUpdate: () => setUpdate(undefined), selectedProfileId, setSelectedProfileId,
  }), [page, settings, profiles, accounts, downloads, games, logs, toasts, toast, run, reload, applySettings, authEvent, lock, refreshLock, booted, update, selectedProfileId, setSelectedProfileId]);

  return <C.Provider value={value}>{children}</C.Provider>;
}

// ---------- formatting ----------

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
}

export function fmtDuration(sec: number): string {
  if (sec < 60) return t('{n} sn', { n: Math.max(0, Math.round(sec)) });
  const m = Math.floor(sec / 60);
  if (m < 60) return t('{n} dk', { n: m });
  const h = Math.floor(m / 60);
  return t('{h} sa {m} dk', { h, m: m % 60 });
}

export function fmtDate(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtRelative(iso?: string): string {
  if (!iso) return t('Hiç oynanmadı');
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return t('Az önce');
  if (s < 3600) return t('{n} dk önce', { n: Math.floor(s / 60) });
  if (s < 86400) return t('{n} sa önce', { n: Math.floor(s / 3600) });
  return t('{n} gün önce', { n: Math.floor(s / 86400) });
}

/** Compact label for the version tile ("1.21.10" → "21.10"). */
export function shortVersion(id: string): string {
  return id.length > 6 && id.startsWith('1.') ? id.slice(2) : id.slice(0, 7);
}

export function fmtCount(n: number): string {
  return new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
}
