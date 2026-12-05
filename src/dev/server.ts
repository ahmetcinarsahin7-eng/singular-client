/**
 * Browser development server: the same NovaService behind HTTP so the UI can
 * be developed and tested in a normal browser with the real core.
 *   POST /rpc {method,args} → {ok,value}|{ok,error}
 *   GET  /events            → Server-Sent Events
 * Not shipped with the app. Tokens are encrypted with a local AES key (dev only).
 */
import { createServer } from 'node:http';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { homedir } from 'node:os';
import { isNovaMethod } from '../shared/api';
import { NovaService } from '../core/service';
import type { SecretCipher } from '../core/store';

const dataDir = process.env.SINGULAR_DATA_DIR ?? join(homedir(), '.singular-client-dev');
const port = Number(process.env.PORT ?? 5199);
const root = join(process.cwd(), 'dist', 'renderer');

mkdirSync(dataDir, { recursive: true });
const keyFile = join(dataDir, 'dev.key');
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
const key = readFileSync(keyFile);
const cipher: SecretCipher = {
  secure: false,
  encrypt(plain) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
  },
  decrypt(b64) {
    const buf = Buffer.from(b64, 'base64');
    const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  },
};

const service = new NovaService({
  dataDir, cipher,
  manifestUrl: process.env.SINGULAR_MANIFEST_URL, // optional override for offline development
  host: {
    appVersion: process.env.NOVA_DEV_VERSION ?? JSON.parse(readFileSync('package.json', 'utf8')).version,
    openPath: async (p) => console.log('[open path]', p),
    openExternal: async (u) => console.log('[open url]', u),
    installUpdate: async (p) => console.log('[install update]', p),
  },
});

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const clients = new Set<import('node:http').ServerResponse>();

void service.init().then(() => startHttp());
service.events.on((e) => { for (const c of clients) c.write(`data: ${JSON.stringify(e)}\n\n`); });

function startHttp() {
createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/rpc') {
    let body = '';
    for await (const c of req) body += c;
    res.setHeader('Content-Type', 'application/json');
    try {
      const { method, args } = JSON.parse(body);
      if (!isNovaMethod(method) || !Array.isArray(args)) throw Object.assign(new Error('Geçersiz çağrı.'), { code: 'BAD_CALL' });
      service.checkAccess(method);
      const value = await (service[method] as (...a: unknown[]) => Promise<unknown>).apply(service, args);
      res.end(JSON.stringify({ ok: true, value: value ?? null }));
    } catch (e: any) {
      res.end(JSON.stringify({ ok: false, error: { code: e?.code ?? 'ERROR', message: e?.message ?? String(e) } }));
    }
    return;
  }
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': ok\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^([/\\])+/, '');
  const file = join(root, rel);
  if (!file.startsWith(root)) { res.statusCode = 403; res.end(); return; }
  try {
    const data = await readFile(file);
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(data);
  } catch {
    res.statusCode = 404; res.end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Singular dev: http://127.0.0.1:${port}  (veri: ${dataDir})`));
}
