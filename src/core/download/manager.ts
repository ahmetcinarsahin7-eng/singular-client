import { createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DownloadJobInfo, DownloadState } from '../../shared/types';
import { ensureDir, fileSize, HttpError, isFileValid, newId, NovaError, sha1File } from '../util';

export interface FileTask {
  url: string;
  dest: string;
  sha1?: string;
  size?: number;
}

interface FileRun {
  task: FileTask;
  downloaded: number; // bytes counted toward progress for this file
  done: boolean;
}

interface Job {
  id: string;
  title: string;
  state: DownloadState;
  files: FileRun[];
  pending: FileRun[];
  inflight: Map<FileRun, AbortController>;
  error?: string;
  createdAt: string;
  samples: { t: number; bytes: number }[];
  resolve: () => void;
  reject: (e: Error) => void;
  promise: Promise<void>;
}

export interface DownloadManagerOptions {
  concurrency: () => number;
  retries?: number;
  onChange?: (jobs: DownloadJobInfo[]) => void;
  userAgent?: string;
}

const ABORT_PAUSE = 'nova:pause';
const ABORT_CANCEL = 'nova:cancel';

/**
 * Single download queue for the whole launcher. Real byte counts drive the
 * progress, every file with a known hash is verified, interrupted files are
 * resumed with HTTP Range requests.
 */
export class DownloadManager {
  private jobs: Job[] = [];
  private active = 0;
  private emitTimer: NodeJS.Timeout | null = null;

  constructor(private opts: DownloadManagerOptions) {}

  /** Queue a job. The returned promise settles when the job completes, fails or is cancelled. */
  enqueue(title: string, tasks: FileTask[]): { id: string; done: Promise<void> } {
    const seen = new Set<string>();
    const files: FileRun[] = [];
    for (const t of tasks) {
      if (seen.has(t.dest)) continue;
      seen.add(t.dest);
      files.push({ task: t, downloaded: 0, done: false });
    }
    let resolve!: () => void, reject!: (e: Error) => void;
    const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
    promise.catch(() => {}); // callers may not await; avoid unhandled rejections
    const job: Job = {
      id: newId(), title, state: 'queued', files, pending: [...files], inflight: new Map(),
      createdAt: new Date().toISOString(), samples: [], resolve, reject, promise,
    };
    this.jobs.push(job);
    if (files.length === 0) this.finish(job, 'completed');
    this.pump();
    this.changed();
    return { id: job.id, done: promise };
  }

  list(): DownloadJobInfo[] {
    return this.jobs.map((j) => this.info(j));
  }

  pause(id: string): void {
    const job = this.get(id);
    if (job.state !== 'running' && job.state !== 'queued') return;
    job.state = 'paused';
    for (const ctrl of job.inflight.values()) ctrl.abort(ABORT_PAUSE);
    this.changed();
  }

  resume(id: string): void {
    const job = this.get(id);
    if (job.state !== 'paused') return;
    job.state = 'queued';
    job.samples = [];
    this.pump();
    this.changed();
  }

  /** Restart a failed job. Files already verified are skipped. */
  retry(id: string): { done: Promise<void> } {
    const job = this.get(id);
    if (job.state !== 'failed' && job.state !== 'cancelled') return { done: job.promise };
    let resolve!: () => void, reject!: (e: Error) => void;
    job.promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
    job.promise.catch(() => {});
    job.resolve = resolve; job.reject = reject;
    job.error = undefined;
    job.state = 'queued';
    job.pending = job.files.filter((f) => !f.done);
    job.samples = [];
    this.pump();
    this.changed();
    return { done: job.promise };
  }

  cancel(id: string): void {
    const job = this.get(id);
    if (job.state === 'completed' || job.state === 'cancelled') return;
    const wasActive = [...job.inflight.keys()];
    for (const ctrl of job.inflight.values()) ctrl.abort(ABORT_CANCEL);
    this.finish(job, 'cancelled', 'İndirme iptal edildi.');
    // Remove partial files of files that never completed.
    for (const f of job.files) if (!f.done) void rm(f.task.dest + '.part', { force: true });
    void wasActive;
  }

  clearFinished(): void {
    this.jobs = this.jobs.filter((j) => j.state === 'running' || j.state === 'queued' || j.state === 'paused');
    this.changed();
  }

  private get(id: string): Job {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new NovaError('NO_JOB', 'İndirme bulunamadı.');
    return job;
  }

  private pump(): void {
    const limit = Math.max(1, this.opts.concurrency());
    while (this.active < limit) {
      const job = this.jobs.find((j) => (j.state === 'queued' || j.state === 'running') && j.pending.length > 0);
      if (!job) break;
      job.state = 'running';
      const file = job.pending.shift()!;
      this.active++;
      void this.runFile(job, file).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private async runFile(job: Job, file: FileRun): Promise<void> {
    const retries = this.opts.retries ?? 3;
    for (let attempt = 0; ; attempt++) {
      const ctrl = new AbortController();
      job.inflight.set(file, ctrl);
      try {
        await this.downloadOne(job, file, ctrl.signal);
        job.inflight.delete(file);
        file.done = true;
        this.changed();
        if (job.files.every((f) => f.done)) this.finish(job, 'completed');
        return;
      } catch (e: any) {
        job.inflight.delete(file);
        const reason = ctrl.signal.reason;
        if (reason === ABORT_PAUSE) { job.pending.unshift(file); this.changed(); return; }
        if (reason === ABORT_CANCEL || job.state === 'cancelled' || job.state === 'failed') return;
        const permanent = e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
        if (attempt >= retries || permanent) {
          // Stop the rest of the job but keep partial files for a later retry.
          for (const c of job.inflight.values()) c.abort(ABORT_PAUSE);
          this.finish(job, 'failed', `${shortName(file.task.dest)}: ${e?.message ?? String(e)}`);
          return;
        }
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        if (job.state === 'paused' || job.state === 'queued') { job.pending.unshift(file); return; }
        if (job.state !== 'running') return;
      }
    }
  }

  private async downloadOne(job: Job, file: FileRun, signal: AbortSignal): Promise<void> {
    const { url, dest, sha1, size } = file.task;
    if (await isFileValid(dest, { sha1, size })) {
      this.addBytes(job, file, (size ?? (await fileSize(dest)) ?? 0) - file.downloaded);
      return;
    }
    await ensureDir(dirname(dest));
    const part = dest + '.part';
    let offset = (await fileSize(part)) ?? 0;
    if (size !== undefined && offset > size) { await rm(part, { force: true }); offset = 0; }

    const headers: Record<string, string> = { 'User-Agent': this.opts.userAgent ?? 'SingularClient' };
    if (offset > 0) headers.Range = `bytes=${offset}-`;
    const res = await fetch(url, { headers, signal });
    if (res.status === 416) { // our partial is already complete (or bogus)
      await rm(part, { force: true });
      throw new NovaError('RANGE', 'Yarım dosya geçersizdi, yeniden indiriliyor.');
    }
    if (!res.ok || !res.body) throw new HttpError(res.status, url, '');
    const append = res.status === 206 && offset > 0;
    if (!append) offset = 0;
    // Progress for this file restarts from the bytes we actually kept.
    this.addBytes(job, file, offset - file.downloaded);

    if (size === undefined) {
      const len = Number(res.headers.get('content-length'));
      if (Number.isFinite(len) && len > 0) file.task.size = offset + len;
    }

    const counter = new Transform({
      transform: (chunk: Buffer, _enc, cb) => { this.addBytes(job, file, chunk.length); cb(null, chunk); },
    });
    await pipeline(Readable.fromWeb(res.body as any), counter, createWriteStream(part, { flags: append ? 'a' : 'w' }), { signal });

    const actualSize = (await fileSize(part)) ?? 0;
    if (file.task.size !== undefined && actualSize !== file.task.size) {
      await rm(part, { force: true });
      this.addBytes(job, file, -file.downloaded);
      throw new NovaError('SIZE_MISMATCH', `Boyut uyuşmuyor (${actualSize}/${file.task.size}).`);
    }
    if (sha1) {
      const got = await sha1File(part);
      if (got !== sha1.toLowerCase()) {
        await rm(part, { force: true });
        this.addBytes(job, file, -file.downloaded);
        throw new NovaError('HASH_MISMATCH', 'Dosya doğrulaması başarısız (SHA1 uyuşmuyor).');
      }
    }
    await rename(part, dest);
  }

  private addBytes(job: Job, file: FileRun, delta: number): void {
    if (!delta) return;
    file.downloaded += delta;
    this.changed();
  }

  private finish(job: Job, state: 'completed' | 'failed' | 'cancelled', error?: string): void {
    if (job.state === 'completed' || job.state === 'cancelled') return;
    job.state = state;
    job.error = error;
    job.pending = [];
    if (state === 'completed') job.resolve();
    else job.reject(new NovaError(state === 'failed' ? 'DOWNLOAD_FAILED' : 'DOWNLOAD_CANCELLED', error ?? state));
    this.changed();
  }

  private info(j: Job): DownloadJobInfo {
    const totalBytes = j.files.reduce((s, f) => s + (f.task.size ?? f.downloaded), 0);
    const downloadedBytes = j.files.reduce((s, f) => s + f.downloaded, 0);
    const now = Date.now();
    j.samples.push({ t: now, bytes: downloadedBytes });
    while (j.samples.length > 2 && now - j.samples[0].t > 5000) j.samples.shift();
    let bps = 0;
    if (j.state === 'running' && j.samples.length >= 2) {
      const a = j.samples[0], b = j.samples[j.samples.length - 1];
      const dt = (b.t - a.t) / 1000;
      if (dt > 0.2) bps = Math.max(0, (b.bytes - a.bytes) / dt);
    }
    const remaining = Math.max(0, totalBytes - downloadedBytes);
    return {
      id: j.id, title: j.title, state: j.state,
      totalFiles: j.files.length, completedFiles: j.files.filter((f) => f.done).length,
      totalBytes, downloadedBytes, bytesPerSecond: Math.round(bps),
      etaSeconds: bps > 0 ? Math.ceil(remaining / bps) : null,
      error: j.error, createdAt: j.createdAt,
    };
  }

  private changed(): void {
    if (this.emitTimer || !this.opts.onChange) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.opts.onChange?.(this.list());
    }, 200);
  }
}

function shortName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p;
}
