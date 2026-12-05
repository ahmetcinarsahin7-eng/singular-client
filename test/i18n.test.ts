import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { en } from '../src/renderer/locales/en';

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(f) ? [p] : [];
  });
}

const unescape = (s: string) => s.replace(/\\'/g, "'").replace(/\\"/g, '"');

test('every Turkish UI string has an English translation', () => {
  const missing = new Set<string>();
  for (const f of files('src/renderer', /\.tsx?$/)) {
    if (f.includes('locales') || f.endsWith('i18n.ts')) continue;
    const s = readFileSync(f, 'utf8');
    const keys = [
      ...[...s.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)].map((m) => unescape(m[2])),
      ...[...s.matchAll(/<Row title="([^"]+)"(?: desc="([^"]+)")?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean),
      ...[...s.matchAll(/label: '([^']+)'/g)].map((m) => m[1]),
      ...[...s.matchAll(/\['\w+', (['"])((?:(?!\1).)+)\1\]/g)].map((m) => m[2]),
      ...[...s.matchAll(/title: '([^']+)', version/g)].map((m) => m[1]),
      ...[...s.matchAll(/items: \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])),
    ];
    for (const k of keys) if (!(k in en.strings)) missing.add(`${f}: ${k}`);
  }
  assert.deepEqual([...missing], []);
});

test('every core error code has an English message', () => {
  const missing = new Set<string>();
  for (const f of files('src/core', /\.ts$/)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/NovaError\('([A-Z_]+)'/g)) {
      if (m[1] !== 'RANGE' && !(m[1] in en.errors)) missing.add(m[1]);
    }
  }
  assert.deepEqual([...missing], []);
});

test('placeholders survive translation', () => {
  for (const [tr, enText] of Object.entries(en.strings)) {
    const a = (tr.match(/\{\w+\}/g) ?? []).sort().join();
    const b = (enText.match(/\{\w+\}/g) ?? []).sort().join();
    assert.equal(b, a, `placeholder mismatch: ${tr}`);
  }
});
