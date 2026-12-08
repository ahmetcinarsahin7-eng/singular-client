import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon } from './icons';
import { Accounts } from './pages/Accounts';
import { Downloads } from './pages/Downloads';
import { Home } from './pages/Home';
import { Profiles } from './pages/Profiles';
import { ProfileDetail } from './pages/ProfileDetail';
import { ContentBrowser } from './pages/Content';
import { InGameMods } from './pages/InGameMods';
import { Shop } from './pages/Shop';
import { Modpacks } from './pages/Modpacks';
import { Settings } from './pages/Settings';
import { Versions } from './pages/Versions';
import { NovaProvider, Page, useNova } from './state';
import { LockScreen, PasswordPrompt, Splash, Welcome } from './gates';
import { LoadingScreen } from './overlays';
import { LaunchBar } from './launchbar';
import { t } from './i18n';
import './styles.css';

const NAV: { id: Page; label: string; icon: keyof typeof Icon }[] = [
  { id: 'home', label: 'Ana Sayfa', icon: 'home' },
  { id: 'profiles', label: 'Profiller', icon: 'layers' },
  { id: 'versions', label: 'Sürümler', icon: 'cube' },
  { id: 'ingame', label: 'Oyun içi modlar', icon: 'eye' },
  { id: 'mods', label: 'Modlar', icon: 'puzzle' },
  { id: 'modpacks', label: "Modpack'ler", icon: 'box' },
  { id: 'shaders', label: "Shader'lar", icon: 'sun' },
  { id: 'resourcepacks', label: 'Resource Pack', icon: 'image' },
  { id: 'shop', label: 'Mağaza', icon: 'bag' },
];
const SYSTEM: typeof NAV = [
  { id: 'downloads', label: 'İndirmeler', icon: 'download' },
  { id: 'accounts', label: 'Hesaplar', icon: 'user' },
  { id: 'settings', label: 'Ayarlar', icon: 'settings' },
];

function Rail() {
  const { page, go, downloads } = useNova();
  const running = downloads.filter((d) => d.state === 'running' || d.state === 'queued').length;
  const item = (n: (typeof NAV)[number]) => {
    const I = Icon[n.icon];
    return (
      <button key={n.id} className={`rail-item ${page === n.id ? 'active' : ''}`} onClick={() => go(n.id)} data-tip={t(n.label)}>
        <I />
        {n.id === 'downloads' && running > 0 && <span className="rail-count">{running}</span>}
      </button>
    );
  };
  return (
    <aside className="rail">
      <div className="rail-brand" onClick={() => go('home')} data-tip="Singular Client"><img src="logo.svg" alt="" /></div>
      <div className="rail-group">{NAV.map(item)}</div>
      <div className="rail-spacer" />
      <div className="rail-group">{SYSTEM.map(item)}</div>
    </aside>
  );
}

function Toasts() {
  const { toasts } = useNova();
  return <div className="toasts">{toasts.map((x) => <div key={x.id} className={`toast ${x.kind}`}>{x.text}</div>)}</div>;
}

function Shell() {
  const { page, settings, booted, lock, accounts } = useNova();
  void settings; // re-render the whole tree when the language changes
  // Startup order: splash → lock screen (if a password is set) → Microsoft sign-in (required) → password question (once) → app.
  let gate: ReactElement | null = null;
  if (!booted || !lock) gate = <Splash />;
  else if (lock.locked) gate = <LockScreen />;
  else if (accounts.length === 0) gate = <Welcome />;
  else if (!lock.passwordPrompted) gate = <PasswordPrompt />;
  if (gate) {
    const key = !booted || !lock ? 'splash' : lock.locked ? 'lock' : accounts.length === 0 ? 'welcome' : 'password';
    return <><div className="titlebar">Singular Client</div><div className="screen" key={key}>{gate}</div><Toasts /></>;
  }
  let view;
  switch (page) {
    case 'home': view = <Home />; break;
    case 'profiles': view = <Profiles />; break;
    case 'profile': view = <ProfileDetail />; break;
    case 'versions': view = <Versions />; break;
    case 'downloads': view = <Downloads />; break;
    case 'accounts': view = <Accounts />; break;
    case 'settings': view = <Settings />; break;
    case 'mods': view = <ContentBrowser kind="mod" />; break;
    case 'ingame': view = <InGameMods />; break;
    case 'shop': view = <Shop />; break;
    case 'shaders': view = <ContentBrowser kind="shader" />; break;
    case 'resourcepacks': view = <ContentBrowser kind="resourcepack" />; break;
    case 'modpacks': view = <Modpacks />; break;
    default: view = <Home />;
  }
  return (
    <>
      <div className="titlebar">Singular Client</div>
      <div className="app screen">
        <Rail />
        <main className="main" key={page}>{view}</main>
        <LaunchBar />
      </div>
      <LoadingScreen />
      <Toasts />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<NovaProvider><Shell /></NovaProvider>);
