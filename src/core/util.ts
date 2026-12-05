import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, writeFile, readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { EventEmitter } from 'node:events';
import type { NovaEvent } from '../shared/types';

export class EventBus {
  private ee = new EventEmitter();
  emit(event: NovaEvent): void { this.ee.emit('event', event); }
  on(listener: (e: NovaEvent) => void): () => void {
    this.ee.on('event', listener);
    return () => this.ee.off('event', listener);
  }
}

/** Error with a user-facing Turkish message and a stable code. */
export class NovaError extends Error {
  constructor(public code: string, message: string, public cause?: unknown) {
    super(message);
    this.name = 'NovaError';
  }
}

export function newId(bytes = 8): string {
  return randomBytes(bytes).toString('hex');
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

/** Write to a temp file then rename, so a crash never leaves a half-written file. */
export async function writeFileAtomic(path: string, data: string | Buffer): Promise<void> {
  await ensureDir(dirname(path));
  const tmp = `${path}.${newId(4)}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, path);
}

export async function readJsonFile<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (e: any) {
    if (e?.code === 'ENOENT') return undefined;
    throw e;
  }
}

export async function sha1File(path: string): Promise<string> {
  const hash = createHash('sha1');
  await new Promise<void>((resolve, reject) => {
    createReadStream(path).on('data', (c) => hash.update(c)).on('end', () => resolve()).on('error', reject);
  });
  return hash.digest('hex');
}

export function sha1(data: string | Buffer): string {
  return createHash('sha1').update(data).digest('hex');
}

export async function fileSize(path: string): Promise<number | undefined> {
  try { return (await stat(path)).size; } catch { return undefined; }
}

/** True when the file exists and (if given) matches size and sha1. */
export async function isFileValid(path: string, expected: { sha1?: string; size?: number }): Promise<boolean> {
  const size = await fileSize(path);
  if (size === undefined) return false;
  if (expected.size !== undefined && expected.size !== size) return false;
  if (expected.sha1) return (await sha1File(path)) === expected.sha1.toLowerCase();
  return true;
}

export interface HttpOptions {
  headers?: Record<string, string>;
  method?: string;
  body?: string;
  timeoutMs?: number;
  retries?: number;
  signal?: AbortSignal;
}

export class HttpError extends NovaError {
  constructor(public status: number, public url: string, public body: string) {
    super('HTTP_' + status, `Sunucu ${status} hatası döndürdü (${new URL(url).host}).`);
  }
}

const USER_AGENT = 'SingularClient/0.4.0 (+https://github.com/singular-client)';

export async function httpRequest(url: string, opts: HttpOptions = {}): Promise<Response> {
  const retries = opts.retries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), opts.timeoutMs ?? 20000);
    const onAbort = () => ctrl.abort(opts.signal?.reason);
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(url, {
        method: opts.method ?? 'GET',
        headers: { 'User-Agent': USER_AGENT, ...opts.headers },
        body: opts.body,
        signal: ctrl.signal,
      });
      // Retry only on transient server errors.
      if (res.status >= 500 && attempt < retries) {
        lastErr = new HttpError(res.status, url, await res.text().catch(() => ''));
      } else {
        return res;
      }
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      lastErr = e;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
    await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
  }
  if (lastErr instanceof NovaError) throw lastErr;
  throw new NovaError('NETWORK', `Bağlantı kurulamadı: ${new URL(url).host}. İnternet bağlantınızı kontrol edin.`, lastErr);
}

export async function httpJson<T>(url: string, opts: HttpOptions = {}): Promise<T> {
  const res = await httpRequest(url, { ...opts, headers: { Accept: 'application/json', ...opts.headers } });
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, url, text);
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new NovaError('BAD_JSON', `Geçersiz yanıt alındı: ${new URL(url).host}`, e);
  }
}
