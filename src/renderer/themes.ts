/**
 * Themes override a handful of CSS variables on :root. The dark structure in
 * styles.css is the base (the "nova" purple theme); each theme tweaks the accent
 * trio, the gradient and the glow, and the colored/light themes also shift the
 * surface and text colors. Add a theme by adding an entry here.
 */
export interface Theme {
  id: string;
  name: string;
  /** Two swatch colors for the picker. */
  swatch: [string, string];
  vars: Record<string, string>;
}

const accent = (a: string, a2: string, a3: string, extra: Record<string, string> = {}): Record<string, string> => ({
  '--accent': a, '--accent-2': a2, '--accent-3': a3,
  '--grad': `linear-gradient(135deg, ${a3} 0%, ${a} 40%, ${a2} 100%)`,
  '--line': `color-mix(in srgb, ${a} 14%, transparent)`,
  '--line-strong': `color-mix(in srgb, ${a} 32%, transparent)`,
  ...extra,
});

export const THEMES: Theme[] = [
  { id: 'nova', name: 'Nova (Mor)', swatch: ['#a855f7', '#6d28d9'], vars: accent('#a855f7', '#7c3aed', '#c084fc') },
  { id: 'okyanus', name: 'Okyanus', swatch: ['#38bdf8', '#2563eb'], vars: accent('#38bdf8', '#2563eb', '#7dd3fc', { '--bg': '#05080f', '--bg-2': '#081222', '--panel': '#0b1626', '--panel-2': '#102033' }) },
  { id: 'orman', name: 'Orman', swatch: ['#34d399', '#059669'], vars: accent('#34d399', '#059669', '#6ee7b7', { '--bg': '#04100b', '--bg-2': '#071a12', '--panel': '#0a2018', '--panel-2': '#0e2b20' }) },
  { id: 'gun-batimi', name: 'Gün Batımı', swatch: ['#fb923c', '#e11d48'], vars: accent('#fb923c', '#e11d48', '#fbbf24', { '--bg': '#120806', '--bg-2': '#1d0c0a', '--panel': '#24110d', '--panel-2': '#301812' }) },
  { id: 'gul', name: 'Gül', swatch: ['#f472b6', '#db2777'], vars: accent('#f472b6', '#db2777', '#f9a8d4', { '--bg': '#120610', '--bg-2': '#1d0a18', '--panel': '#240e1e', '--panel-2': '#311328' }) },
  { id: 'kor', name: 'Kor', swatch: ['#f87171', '#dc2626'], vars: accent('#f87171', '#dc2626', '#fca5a5', { '--bg': '#100505', '--bg-2': '#1a0909', '--panel': '#210c0c', '--panel-2': '#2c1111' }) },
  { id: 'gece', name: 'Gece Mavisi', swatch: ['#818cf8', '#4f46e5'], vars: accent('#818cf8', '#4f46e5', '#a5b4fc', { '--bg': '#060713', '--bg-2': '#0a0c1f', '--panel': '#0e1029', '--panel-2': '#141634' }) },
  {
    id: 'aydinlik', name: 'Aydınlık', swatch: ['#7c3aed', '#e5e7eb'],
    vars: accent('#7c3aed', '#6d28d9', '#8b5cf6', {
      '--bg': '#f4f2fb', '--bg-2': '#ffffff', '--panel': '#ffffff', '--panel-2': '#f3f0fa',
      '--text': '#1c1530', '--muted': '#5b5470', '--dim': '#8b84a0',
      '--line': 'rgba(124,58,237,0.16)', '--line-strong': 'rgba(124,58,237,0.34)',
    }),
  },
];

export function applyTheme(id: string): void {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  const root = document.documentElement;
  // Clear any previously-set theme vars, then apply.
  for (const t of THEMES) for (const k of Object.keys(t.vars)) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(k, v);
  root.dataset.theme = theme.id;
  root.classList.toggle('theme-light', theme.id === 'aydinlik');
}
