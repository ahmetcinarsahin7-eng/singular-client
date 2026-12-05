import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => unknown;

export interface TestServer {
  url: string;
  hits: Map<string, number>;
  close(): Promise<void>;
}

/** Local HTTP server. Static entries support Range requests and optional slow streaming. */
export async function startServer(routes: Record<string, Buffer | string | Handler>, opts: { bytesPerTick?: number } = {}): Promise<TestServer> {
  const hits = new Map<string, number>();
  const server: Server = createServer(async (req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const route = routes[path];
    let body = '';
    for await (const c of req) body += c;
    if (route === undefined) { res.statusCode = 404; res.end('not found'); return; }
    if (typeof route === 'function') { await route(req, res, body); return; }
    const data = Buffer.isBuffer(route) ? route : Buffer.from(route);
    let start = 0;
    const range = req.headers.range?.match(/bytes=(\d+)-/);
    if (range) {
      start = Number(range[1]);
      if (start >= data.length) { res.statusCode = 416; res.end(); return; }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${data.length - 1}/${data.length}`);
    }
    res.setHeader('Content-Length', data.length - start);
    res.setHeader('Accept-Ranges', 'bytes');
    const chunk = opts.bytesPerTick;
    if (!chunk) { res.end(data.subarray(start)); return; }
    let pos = start;
    const timer = setInterval(() => {
      if (res.destroyed) { clearInterval(timer); return; }
      const next = Math.min(data.length, pos + chunk);
      res.write(data.subarray(pos, next));
      pos = next;
      if (pos >= data.length) { clearInterval(timer); res.end(); }
    }, 10);
    res.on('close', () => clearInterval(timer));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  return {
    url: `http://127.0.0.1:${port}`,
    hits,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

export async function tempDir(prefix = 'nova-test-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** Build a zip with Python's zipfile (test fixture only). */
export function makeZip(path: string, files: Record<string, string>): void {
  const script = 'import sys,json,zipfile\nz=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED)\nfor k,v in json.loads(sys.argv[2]).items(): z.writestr(k,v)\nz.close()';
  execFileSync('python3', ['-c', script, path, JSON.stringify(files)]);
}

export function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
