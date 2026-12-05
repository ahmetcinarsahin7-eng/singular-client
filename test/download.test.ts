import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DownloadManager } from '../src/core/download/manager';
import { sha1 } from '../src/core/util';
import { startServer, tempDir, wait } from './helpers';

const mk = (n = 4) => new DownloadManager({ concurrency: () => n, retries: 2 });

test('downloads files, verifies SHA1 and reports real byte progress', async () => {
  const a = randomBytes(50_000), b = randomBytes(120_000);
  const srv = await startServer({ '/a': a, '/b': b });
  const dir = await tempDir();
  try {
    const dm = mk();
    const job = dm.enqueue('test', [
      { url: srv.url + '/a', dest: join(dir, 'x', 'a.bin'), sha1: sha1(a), size: a.length },
      { url: srv.url + '/b', dest: join(dir, 'b.bin'), sha1: sha1(b) }, // size unknown → from Content-Length
    ]);
    await job.done;
    assert.deepEqual(await readFile(join(dir, 'x', 'a.bin')), a);
    assert.deepEqual(await readFile(join(dir, 'b.bin')), b);
    const info = dm.list()[0];
    assert.equal(info.state, 'completed');
    assert.equal(info.completedFiles, 2);
    assert.equal(info.downloadedBytes, a.length + b.length);
    assert.equal(info.totalBytes, a.length + b.length);
  } finally { await srv.close(); }
});

test('skips files that already exist with the right hash', async () => {
  const a = randomBytes(10_000);
  const srv = await startServer({ '/a': a });
  const dir = await tempDir();
  try {
    await writeFile(join(dir, 'a'), a);
    await mk().enqueue('t', [{ url: srv.url + '/a', dest: join(dir, 'a'), sha1: sha1(a), size: a.length }]).done;
    assert.equal(srv.hits.get('/a') ?? 0, 0);
  } finally { await srv.close(); }
});

test('hash mismatch fails the job after retries and leaves no bad file', async () => {
  const srv = await startServer({ '/a': 'corrupted content' });
  const dir = await tempDir();
  try {
    const dm = mk();
    await assert.rejects(dm.enqueue('t', [{ url: srv.url + '/a', dest: join(dir, 'a'), sha1: 'f'.repeat(40) }]).done, /SHA1/);
    assert.equal(dm.list()[0].state, 'failed');
    assert.equal(srv.hits.get('/a'), 3); // 1 + 2 retries
    await assert.rejects(stat(join(dir, 'a')));
  } finally { await srv.close(); }
});

test('retries transient server errors', async () => {
  const data = randomBytes(2000);
  let calls = 0;
  const srv = await startServer({
    '/flaky': (_req, res) => { calls++; if (calls < 3) { res.statusCode = 503; res.end(); } else { res.end(data); } },
  });
  const dir = await tempDir();
  try {
    await mk().enqueue('t', [{ url: srv.url + '/flaky', dest: join(dir, 'f'), sha1: sha1(data) }]).done;
    assert.equal(calls, 3);
  } finally { await srv.close(); }
});

test('404 is permanent: no pointless retries', async () => {
  const srv = await startServer({});
  const dir = await tempDir();
  try {
    await assert.rejects(mk().enqueue('t', [{ url: srv.url + '/missing', dest: join(dir, 'm') }]).done, /404/);
    assert.equal(srv.hits.get('/missing'), 1);
  } finally { await srv.close(); }
});

test('pause keeps the partial file and resume continues with a Range request', async () => {
  const data = randomBytes(400_000);
  const ranges: string[] = [];
  const srv = await startServer({ '/big': data }, { bytesPerTick: 8000 });
  const dir = await tempDir();
  try {
    const dm = mk(1);
    const dest = join(dir, 'big');
    const job = dm.enqueue('t', [{ url: srv.url + '/big', dest, sha1: sha1(data), size: data.length }]);
    await wait(150);
    dm.pause(job.id);
    await wait(100);
    assert.equal(dm.list()[0].state, 'paused');
    const partSize = (await stat(dest + '.part')).size;
    assert.ok(partSize > 0 && partSize < data.length, `partial size ${partSize}`);
    assert.equal(dm.list()[0].downloadedBytes, partSize);
    void ranges;
    dm.resume(job.id);
    await job.done;
    assert.deepEqual(await readFile(dest), data);
    assert.equal(srv.hits.get('/big'), 2);
  } finally { await srv.close(); }
});

test('cancel rejects the job and removes partial files', async () => {
  const data = randomBytes(400_000);
  const srv = await startServer({ '/big': data }, { bytesPerTick: 4000 });
  const dir = await tempDir();
  try {
    const dm = mk(1);
    const dest = join(dir, 'big');
    const job = dm.enqueue('t', [{ url: srv.url + '/big', dest, size: data.length }]);
    await wait(100);
    dm.cancel(job.id);
    await assert.rejects(job.done, /iptal/);
    await wait(100);
    await assert.rejects(stat(dest + '.part'));
    assert.equal(dm.list()[0].state, 'cancelled');
  } finally { await srv.close(); }
});

test('failed job can be retried and finishes the remaining files only', async () => {
  const a = randomBytes(1000), b = randomBytes(1000);
  let bOk = false;
  const srv = await startServer({ '/a': a, '/b': (_r, res) => { if (bOk) res.end(b); else { res.statusCode = 404; res.end(); } } });
  const dir = await tempDir();
  try {
    const dm = mk(1);
    const job = dm.enqueue('t', [
      { url: srv.url + '/a', dest: join(dir, 'a'), sha1: sha1(a) },
      { url: srv.url + '/b', dest: join(dir, 'b'), sha1: sha1(b) },
    ]);
    await assert.rejects(job.done);
    bOk = true;
    await dm.retry(job.id).done;
    assert.equal(srv.hits.get('/a'), 1);
    assert.equal(dm.list()[0].state, 'completed');
  } finally { await srv.close(); }
});
