// Publish the built installer so the website picks it up.
//
//  Netlify site (GitHub Releases):  GITHUB_REPO=sahip/singular-client GITHUB_TOKEN=… npm run publish
//  Own Node server:                 SINGULAR_SITE_URL=https://… PUBLISH_TOKEN=… npm run publish
//
// Version comes from package.json, notes from the matching CHANGELOG.md section.
// Versions with a "-" (e.g. 0.5.0-beta.1) or --beta are published as beta.
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const file = process.env.SINGULAR_INSTALLER ?? `release/SingularClient-Setup-${version}.exe`;
let size;
try { size = statSync(file).size; } catch { fail(`${file} bulunamadı. Önce "npm run dist" çalıştırın.`); }
const name = file.split(/[\\/]/).pop();
const beta = process.argv.includes('--beta') || version.includes('-');
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const section = changelog.split(/^## /m).find((s) => s.startsWith(version + ' ') || s.startsWith(version + '\n'));
const notes = section ? section.split('\n').slice(1).join('\n').trim() : '';
const stream = () => Readable.toWeb(createReadStream(file));

function fail(msg) { console.error(msg); process.exit(1); }

async function sha256() {
  const h = createHash('sha256');
  for await (const c of createReadStream(file)) h.update(c);
  return h.digest('hex');
}

if (process.env.GITHUB_REPO) {
  const repo = process.env.GITHUB_REPO;
  const token = process.env.GITHUB_TOKEN;
  if (!token) fail('GITHUB_TOKEN gerekli (repo yazma izinli fine-grained token).');
  const api = process.env.GITHUB_API_BASE ?? 'https://api.github.com';
  const uploads = process.env.GITHUB_UPLOADS_BASE ?? 'https://uploads.github.com';
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'singular-publish', 'X-GitHub-Api-Version': '2022-11-28' };
  const hash = await sha256();
  const created = await fetch(`${api}/repos/${repo}/releases`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag_name: `v${version}`, name: `SINGULAR CLIENT v${version}`, body: `${notes}\n\nSHA-256: ${hash}`, prerelease: beta, draft: true }),
  });
  const rel = await created.json();
  if (!created.ok) fail(`GitHub release oluşturulamadı (${created.status}): ${rel.message ?? ''}${rel.errors?.[0]?.code === 'already_exists' ? ' — bu sürüm zaten var.' : ''}`);
  const up = await fetch(`${uploads}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) }, body: stream(), duplex: 'half',
  });
  if (!up.ok) {
    await fetch(`${api}/repos/${repo}/releases/${rel.id}`, { method: 'DELETE', headers });
    fail(`Dosya yüklenemedi (${up.status}). Taslak sürüm silindi.`);
  }
  // Publish only after the installer is fully uploaded, so the site never shows a release without a file.
  const pub = await fetch(`${api}/repos/${repo}/releases/${rel.id}`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ draft: false }) });
  if (!pub.ok) fail(`Sürüm yayınlanamadı (${pub.status}).`);
  console.log(`✓ v${version} GitHub'da yayınlandı (${beta ? 'beta' : 'stable'})\n  ${(await pub.json()).html_url}\n  SHA-256 ${hash}\n  Site birkaç dakika içinde günceller.`);
} else {
  const site = process.env.SINGULAR_SITE_URL?.replace(/\/$/, '');
  const token = process.env.PUBLISH_TOKEN;
  if (!site || !token) fail('GITHUB_REPO + GITHUB_TOKEN (Netlify) veya SINGULAR_SITE_URL + PUBLISH_TOKEN (kendi sunucunuz) ayarlayın.');
  const res = await fetch(`${site}/api/releases/${encodeURIComponent(version)}?file=${encodeURIComponent(name)}&channel=${beta ? 'beta' : 'stable'}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Length': String(size), 'x-release-notes': Buffer.from(notes).toString('base64') },
    body: stream(), duplex: 'half',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) fail(`Yayınlanamadı (${res.status}): ${body.error ?? ''}`);
  console.log(`✓ v${body.version} yayınlandı (${body.channel})\n  ${site}${body.url}\n  SHA-256 ${body.sha256}`);
}
