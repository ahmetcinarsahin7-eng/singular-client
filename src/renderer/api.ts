import type { NovaApi, NovaMethod } from '../shared/api';
import type { NovaEvent } from '../shared/types';

type RpcResult = { ok: true; value: unknown } | { ok: false; error: { code: string; message: string } };

interface Bridge {
  call(method: string, args: unknown[]): Promise<RpcResult>;
  on(listener: (e: NovaEvent) => void): () => void;
  platform: string;
}

const bridge: Bridge | undefined = (window as any).nova;

export class ApiError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

async function call(method: NovaMethod, args: unknown[]): Promise<unknown> {
  const r: RpcResult = bridge
    ? await bridge.call(method, args)
    // Browser development: same API over HTTP (src/dev/server.ts).
    : await fetch('/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method, args }) }).then((x) => x.json());
  if (!r.ok) throw new ApiError(r.error.code, r.error.message);
  return r.value;
}

/** Typed client: api.listVersions() → main process NovaService.listVersions(). */
export const api = new Proxy({} as NovaApi, {
  get: (_t, method: string) => (...args: unknown[]) => call(method as NovaMethod, args),
});

export function onNovaEvent(listener: (e: NovaEvent) => void): () => void {
  if (bridge) return bridge.on(listener);
  const es = new EventSource('/events');
  es.onmessage = (m) => listener(JSON.parse(m.data));
  return () => es.close();
}

export const isElectron = !!bridge;
