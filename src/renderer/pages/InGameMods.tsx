import { useEffect, useMemo, useState } from 'react';
import type { ContentItem } from '../../shared/types';
import { api } from '../api';
import { Spinner } from '../components';
import { Icon } from '../icons';
import { useNova } from '../state';
import { t } from '../i18n';
import { loaderLabel } from './loaderLabels';

type Cat = 'hud' | 'mechanic' | 'map' | 'tool';

interface Feature {
  id: string;
  label: string;
  desc: string;
  cat: Cat;
  icon: keyof typeof Icon;
  /** Modrinth search query used to find a real Fabric mod for this feature. */
  query: string;
  /** Keywords to recognise an already-installed mod by its title. */
  match: string[];
}

/**
 * Lunar-style in-game mods. Each tile installs a real, open-source Fabric mod from
 * Modrinth that provides the feature — the launcher already installs Fabric and mods,
 * so these genuinely work in-game. "Options" opens the full browser to pick another.
 */
const FEATURES: Feature[] = [
  { id: 'fps', label: 'FPS Göstergesi', desc: 'Ekranda anlık FPS sayacı.', cat: 'hud', icon: 'eye', query: 'fps display', match: ['fps'] },
  { id: 'cps', label: 'CPS (Tık/sn)', desc: 'Saniyedeki tıklama sayısını gösterir.', cat: 'hud', icon: 'terminal', query: 'cps mod', match: ['cps', 'clicks per second'] },
  { id: 'keystrokes', label: 'Keystrokes', desc: 'Basılan tuşları ekranda gösterir.', cat: 'hud', icon: 'terminal', query: 'keystrokes', match: ['keystroke'] },
  { id: 'armor', label: 'Armor HUD', desc: 'Zırh ve eşya dayanıklılığını gösterir.', cat: 'hud', icon: 'box', query: 'armor hud', match: ['armor'] },
  { id: 'coords', label: 'Koordinatlar', desc: 'Konum ve yön bilgisini gösterir.', cat: 'hud', icon: 'external', query: 'coordinates hud', match: ['coordinate'] },
  { id: 'ping', label: 'Ping Göstergesi', desc: 'Sunucu gecikmeni ekranda gösterir.', cat: 'hud', icon: 'info', query: 'ping display', match: ['ping'] },
  { id: 'zoom', label: 'Zoom', desc: 'Optifine tarzı yakınlaştırma tuşu.', cat: 'mechanic', icon: 'search', query: 'zoomify', match: ['zoom'] },
  { id: 'sprint', label: 'Toggle Sprint', desc: 'Otomatik koşma / sürekli sprint.', cat: 'mechanic', icon: 'play', query: 'auto sprint', match: ['sprint'] },
  { id: 'mouse', label: 'Mouse Tweaks', desc: 'Envanterde daha akıcı fare kontrolü.', cat: 'mechanic', icon: 'settings', query: 'mouse tweaks', match: ['mouse'] },
  { id: 'minimap', label: 'Minimap & Waypoints', desc: 'Köşede harita ve işaret noktaları.', cat: 'map', icon: 'image', query: 'minimap', match: ['minimap', 'waypoint'] },
  { id: 'modmenu', label: 'Mod Menüsü', desc: 'Oyun içinden modları aç/kapat ve ayarla.', cat: 'tool', icon: 'puzzle', query: 'mod menu', match: ['mod menu', 'modmenu'] },
  { id: 'sodium', label: 'Performans (Sodium)', desc: 'FPS’i ciddi şekilde artıran render motoru.', cat: 'tool', icon: 'refresh', query: 'sodium', match: ['sodium'] },
];

const CATS: { id: Cat | 'all'; label: string }[] = [
  { id: 'all', label: 'Tümü' },
  { id: 'hud', label: 'HUD' },
  { id: 'mechanic', label: 'Mekanik' },
  { id: 'map', label: 'Harita' },
  { id: 'tool', label: 'Araçlar' },
];

export function InGameMods() {
  const { profiles, run, toast, go } = useNova();
  const [profileId, setProfileId] = useState<string>(() => localStorage.getItem('nova:lastProfile') ?? '');
  const profile = profiles.find((p) => p.id === profileId) ?? profiles[0];
  const [cat, setCat] = useState<Cat | 'all'>('all');
  const [busy, setBusy] = useState<string>();
  const [installed, setInstalled] = useState<Set<string>>(new Set());

  const needsLoader = profile && profile.loader.type === 'vanilla';

  // Best-effort: mark a feature installed if a mod whose title matches is already present.
  useEffect(() => {
    if (!profile) { setInstalled(new Set()); return; }
    api.listContent(profile.id).then((list) => {
      const titles = list.filter((c) => c.kind === 'mod').map((c) => c.title.toLowerCase());
      const s = new Set<string>();
      for (const f of FEATURES) if (titles.some((tt) => f.match.some((m) => tt.includes(m)))) s.add(f.id);
      setInstalled(s);
    }).catch(() => {});
  }, [profile?.id]);

  const shown = useMemo(() => cat === 'all' ? FEATURES : FEATURES.filter((f) => f.cat === cat), [cat]);

  const hudInstalled = installed.has('singular-hud');
  const [hudBusy, setHudBusy] = useState(false);
  useEffect(() => {
    if (!profile) return;
    api.listContent(profile.id).then((list) => {
      if (list.some((c) => c.projectId === 'singular-ingame')) setInstalled((s) => new Set(s).add('singular-hud'));
    }).catch(() => {});
  }, [profile?.id]);
  const installHud = async () => {
    if (!profile) return;
    setHudBusy(true);
    const r = await run(() => api.installSingularHud(profile.id));
    if (r) { toast(t('Singular HUD kuruldu (v{v}).', { v: r.version }), 'ok'); setInstalled((s) => new Set(s).add('singular-hud')); }
    setHudBusy(false);
  };

  const installFeature = async (f: Feature) => {
    if (!profile) return;
    setBusy(f.id);
    const loader = profile.loader.type !== 'vanilla' ? profile.loader.type : 'fabric';
    const res = await run(async () => {
      const found = await api.searchContent('modrinth', { q: f.query, kind: 'mod', gameVersion: profile.versionId, loader, sort: 'relevance', limit: 5 });
      const item: ContentItem | undefined = found.items[0];
      if (!item) throw new Error(t('{name} için uygun mod bulunamadı.', { name: f.label }));
      await api.installContent(profile.id, item);
      return item;
    });
    if (res) { toast(t('{name} kuruldu.', { name: res.title }), 'ok'); setInstalled((s) => new Set(s).add(f.id)); }
    setBusy(undefined);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{t('Oyun içi modlar')}</h1><p>{t('Lunar tarzı özellikler — her biri gerçek bir Fabric modu olarak profiline kurulur.')}</p></div>
      </div>

      <div className="browser-head">
        <select className="select" style={{ width: 240 }} value={profile?.id ?? ''} onChange={(e) => setProfileId(e.target.value)}>
          {profiles.length === 0 && <option>{t('Önce profil oluşturun')}</option>}
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.versionId}{p.loader.type !== 'vanilla' ? ` · ${loaderLabel(p.loader.type)}` : ''}</option>)}
        </select>
        <div className="src-tabs ingame-cats">
          {CATS.map((c) => <button key={c.id} className={`tab ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{t(c.label)}</button>)}
        </div>
      </div>

      {needsLoader && (
        <div className="alert warn" style={{ marginBottom: 14 }}><Icon.alert />
          <div>{t('Bu profil Vanilla. Oyun içi modlar için önce Fabric veya Quilt ekleyin.')} <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => go('profiles')}>{t('Profili düzenle')}</button></div>
        </div>
      )}

      {(cat === 'all' || cat === 'hud') && (
        <div className={`hud-hero ${hudInstalled ? 'on' : ''}`}>
          <div className="hud-hero-badge"><Icon.eye /></div>
          <div className="grow">
            <div className="hud-hero-title">Singular HUD <span className="hud-hero-tag">{t('kendi modumuz')}</span></div>
            <div className="hud-hero-desc">{t('FPS, koordinatlar, CPS ve zoom — tek tıkla profiline kurulan kendi oyun içi modumuz.')}</div>
          </div>
          {hudInstalled ? (
            <button className="btn sm ok-pill" disabled><Icon.check /> {t('KURULU')}</button>
          ) : (
            <button className="btn primary" disabled={!profile || needsLoader || hudBusy} onClick={installHud}>
              {hudBusy ? <><Spinner /> {t('Kuruluyor…')}</> : <><Icon.download /> {t('KUR')}</>}
            </button>
          )}
        </div>
      )}

      <div className="ingame-grid">
        {shown.map((f) => {
          const I = Icon[f.icon];
          const isInstalled = installed.has(f.id);
          return (
            <div className={`ingame-card ${isInstalled ? 'on' : ''}`} key={f.id}>
              <div className="ig-icon"><I /></div>
              <div className="ig-name">{t(f.label)}</div>
              <div className="ig-desc">{t(f.desc)}</div>
              <div className="ig-actions">
                <button className="btn ghost sm" onClick={() => go('mods')}>{t('Seçenekler')}</button>
                {isInstalled ? (
                  <button className="btn sm ok-pill" disabled><Icon.check /> {t('KURULU')}</button>
                ) : (
                  <button className="btn primary sm" disabled={!profile || needsLoader || busy === f.id} onClick={() => installFeature(f)}>
                    {busy === f.id ? <><Spinner /> {t('Kuruluyor…')}</> : <><Icon.download /> {t('KUR')}</>}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
