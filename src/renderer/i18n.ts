/**
 * Launcher translations. Keys are the Turkish source strings (gettext style),
 * so Turkish needs no table and the code stays readable. To add a language:
 * create locales/<code>.ts with the same keys, register it in LOCALES and add
 * the code to Settings['language'] in src/shared/types.ts.
 * `npm test` checks that every t('…') key in the renderer has a translation.
 */
import { en } from './locales/en';

export type Lang = 'tr' | 'en';

export const LANGUAGES: { code: Lang; name: string; locale: string }[] = [
  { code: 'tr', name: 'Türkçe', locale: 'tr-TR' },
  { code: 'en', name: 'English', locale: 'en-US' },
];

const LOCALES: Record<Exclude<Lang, 'tr'>, { strings: Record<string, string>; errors: Record<string, string> }> = { en };

let current: Lang = (() => {
  try { return (localStorage.getItem('nova:lang') as Lang) || 'tr'; } catch { return 'tr'; }
})();

export function setLang(l: Lang) {
  current = l;
  try { localStorage.setItem('nova:lang', l); } catch { /* storage unavailable */ }
  document.documentElement.lang = l;
}
export function getLang(): Lang { return current; }
export function locale(): string { return LANGUAGES.find((x) => x.code === current)!.locale; }

/** Translate a Turkish source string; `{name}` placeholders are filled from vars. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = current === 'tr' ? key : LOCALES[current].strings[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Messages produced by the core (errors, progress). Translated by error code or known pattern. */
export function tCore(message: string | undefined, code?: string): string {
  if (!message) return '';
  if (current === 'tr') return message;
  const table = LOCALES[current];
  if (code) {
    const byCode = table.errors[code] ?? (code.startsWith('HTTP_') ? table.errors.HTTP?.replace('{status}', code.slice(5)) : undefined);
    if (byCode) return byCode;
  }
  if (table.strings[message]) return table.strings[message];
  const java = message.match(/^Java (\d+) hazırlanıyor…$/);
  if (java) return t('Java {n} hazırlanıyor…', { n: java[1] });
  const exit = message.match(/^Minecraft (-?\d+) çıkış koduyla kapandı/);
  if (exit) return t('Minecraft {code} çıkış koduyla kapandı. Ayrıntılar için günlüğe bakın.', { code: exit[1] });
  return message;
}
