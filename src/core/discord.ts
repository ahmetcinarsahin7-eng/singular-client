import { connect, Socket } from 'node:net';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

/**
 * Minimal Discord Rich Presence client over Discord's local IPC socket
 * (Windows named pipe \\?\pipe\discord-ipc-N, Unix socket elsewhere).
 * Frames: [opcode u32 LE][length u32 LE][JSON]. Opcodes: 0 handshake, 1 frame, 2 close.
 * Reconnects automatically while enabled, so starting Discord later just works.
 */
export interface Presence {
  details?: string;
  state?: string;
  startTimestamp?: number; // ms epoch
  largeImageKey?: string;
  largeImageText?: string;
  smallImageKey?: string;
  smallImageText?: string;
  buttons?: { label: string; url: string }[];
}

export function ipcPaths(): string[] {
  if (process.platform === 'win32') return Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || tmpdir();
  const dirs = [base, join(base, 'app', 'com.discordapp.Discord'), join(base, 'snap.discord'), '/tmp'];
  return dirs.flatMap((d) => Array.from({ length: 10 }, (_, i) => join(d, `discord-ipc-${i}`)));
}

export function encodeFrame(op: number, payload: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(payload), 'utf8');
  const head = Buffer.alloc(8);
  head.writeUInt32LE(op, 0);
  head.writeUInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

export class DiscordPresence {
  private socket?: Socket;
  private ready = false;
  private enabled = false;
  private current: Presence | null = null;
  private retryTimer?: NodeJS.Timeout;
  private buffer = Buffer.alloc(0);

  constructor(private clientId: () => string, private paths: () => string[] = ipcPaths, private retryMs = 15_000) {}

  get connected() { return this.ready; }

  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) void this.connect();
    else this.shutdown();
  }

  /** Set (or clear with null) the activity. Sent now if connected, otherwise on the next connect. */
  set(presence: Presence | null) {
    this.current = presence;
    if (this.ready) this.sendActivity();
  }

  private async connect(): Promise<void> {
    clearTimeout(this.retryTimer);
    const id = this.clientId().trim();
    if (!this.enabled || !id || this.socket) return;
    for (const path of this.paths()) {
      const sock = await new Promise<Socket | undefined>((resolve) => {
        const s = connect(path);
        s.once('connect', () => resolve(s));
        s.once('error', () => resolve(undefined));
      });
      if (!sock) continue;
      this.socket = sock;
      this.buffer = Buffer.alloc(0);
      sock.on('data', (d: Buffer) => this.onData(d));
      sock.on('close', () => this.onClose());
      sock.on('error', () => {});
      sock.write(encodeFrame(0, { v: 1, client_id: id }));
      return;
    }
    this.scheduleRetry();
  }

  private onData(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 8) {
      const op = this.buffer.readUInt32LE(0);
      const len = this.buffer.readUInt32LE(4);
      if (this.buffer.length < 8 + len) return;
      let msg: any = {};
      try { msg = JSON.parse(this.buffer.subarray(8, 8 + len).toString('utf8')); } catch { /* ignore */ }
      this.buffer = this.buffer.subarray(8 + len);
      if (op === 1 && msg.evt === 'READY') { this.ready = true; this.sendActivity(); }
      else if (op === 2) this.socket?.destroy(); // Discord closed us (e.g. invalid client id)
      else if (op === 3) this.socket?.write(encodeFrame(4, msg)); // ping → pong
    }
  }

  private sendActivity() {
    const p = this.current;
    const activity = p ? {
      details: p.details?.slice(0, 128),
      state: p.state?.slice(0, 128),
      timestamps: p.startTimestamp ? { start: Math.floor(p.startTimestamp / 1000) } : undefined,
      assets: (p.largeImageKey || p.smallImageKey) ? {
        large_image: p.largeImageKey, large_text: p.largeImageText,
        small_image: p.smallImageKey, small_text: p.smallImageText,
      } : undefined,
      buttons: p.buttons?.slice(0, 2),
      instance: false,
    } : null;
    this.socket?.write(encodeFrame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: randomUUID() }));
  }

  private onClose() {
    this.ready = false;
    this.socket = undefined;
    if (this.enabled) this.scheduleRetry();
  }

  private scheduleRetry() {
    clearTimeout(this.retryTimer);
    if (this.enabled) { this.retryTimer = setTimeout(() => void this.connect(), this.retryMs); this.retryTimer.unref?.(); }
  }

  private shutdown() {
    clearTimeout(this.retryTimer);
    if (this.socket) {
      try { if (this.ready) this.socket.write(encodeFrame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: null }, nonce: randomUUID() })); } catch { /* closing */ }
      this.socket.end();
      this.socket.destroy();
    }
    this.socket = undefined;
    this.ready = false;
  }

  /** Re-handshake with a new application ID. */
  restart() {
    if (!this.enabled) return;
    this.shutdown();
    void this.connect();
  }

  dispose() { this.enabled = false; this.shutdown(); }
}
