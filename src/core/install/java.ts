import { execFile } from 'node:child_process';
import { chmod, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { JavaInstall } from '../../shared/types';
import type { DownloadManager, FileTask } from '../download/manager';
import { currentPlatform } from '../versions';
import { ensureDir, httpJson, NovaError } from '../util';

const exec = promisify(execFile);

export const JAVA_RUNTIME_INDEX =
  'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

/** Parse the first line of `java -version` output. */
export function parseJavaVersion(output: string): { version: string; major: number } | undefined {
  const m = output.match(/version "([^"]+)"/);
  if (!m) return undefined;
  const version = m[1];
  const parts = version.split(/[._-]/).map((p) => parseInt(p, 10));
  const major = parts[0] === 1 ? parts[1] : parts[0];
  return Number.isFinite(major) ? { version, major } : undefined;
}

const isWin = process.platform === 'win32';
const javaExe = isWin ? 'java.exe' : 'java';

async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}

async function subdirs(p: string): Promise<string[]> {
  try { return (await readdir(p, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => join(p, d.name)); }
  catch { return []; }
}

export class JavaManager {
  constructor(private mcDir: () => string, private downloads: DownloadManager) {}

  runtimeDir() { return join(this.mcDir(), 'runtime'); }

  async probe(javaPath: string, source: JavaInstall['source']): Promise<JavaInstall | undefined> {
    try {
      const { stderr, stdout } = await exec(javaPath, ['-version'], { timeout: 8000, windowsHide: true });
      const v = parseJavaVersion(stderr || stdout);
      return v ? { path: javaPath, ...v, source } : undefined;
    } catch {
      return undefined;
    }
  }

  /** Find Java installations: Mojang runtimes we manage, JAVA_HOME, PATH and the usual vendor folders. */
  async detect(): Promise<JavaInstall[]> {
    const candidates = new Map<string, JavaInstall['source']>();
    const add = (bin: string, src: JavaInstall['source']) => { if (!candidates.has(bin)) candidates.set(bin, src); };

    for (const comp of await subdirs(this.runtimeDir())) {
      add(join(comp, 'bin', javaExe), 'mojang-runtime');
      add(join(comp, 'jre.bundle', 'Contents', 'Home', 'bin', javaExe), 'mojang-runtime');
    }
    if (process.env.JAVA_HOME) add(join(process.env.JAVA_HOME, 'bin', javaExe), 'system');

    const roots: string[] = [];
    if (isWin) {
      for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432]) {
        if (!base) continue;
        for (const vendor of ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru', 'AdoptOpenJDK']) {
          roots.push(join(base, vendor));
        }
      }
      if (process.env.LOCALAPPDATA) {
        // Runtimes installed by the official Minecraft Launcher (Microsoft Store and classic).
        roots.push(join(process.env.LOCALAPPDATA, 'Packages', 'Microsoft.4297127D64EC6_8wekyb3d8bbwe', 'LocalCache', 'Local', 'runtime'));
      }
      if (process.env['ProgramFiles(x86)']) roots.push(join(process.env['ProgramFiles(x86)'], 'Minecraft Launcher', 'runtime'));
    } else {
      roots.push('/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', join(process.env.HOME ?? '', '.sdkman', 'candidates', 'java'));
    }
    for (const root of roots) {
      for (const d of await subdirs(root)) {
        add(join(d, 'bin', javaExe), 'system');
        add(join(d, 'Contents', 'Home', 'bin', javaExe), 'system');
        for (const inner of await subdirs(d)) add(join(inner, 'bin', javaExe), 'system'); // runtime/<comp>/<platform>/<comp>
      }
    }
    try {
      const { stdout } = await exec(isWin ? 'where' : 'which', isWin ? ['java'] : ['-a', 'java'], { timeout: 5000, windowsHide: true });
      for (const line of stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) add(line, 'system');
    } catch { /* no java on PATH */ }

    const results: JavaInstall[] = [];
    const seen = new Set<string>();
    for (const [bin, src] of candidates) {
      if (!(await exists(bin))) continue;
      const info = await this.probe(bin, src);
      if (info && !seen.has(info.path.toLowerCase())) { seen.add(info.path.toLowerCase()); results.push(info); }
    }
    return results.sort((a, b) => b.major - a.major);
  }

  /** On Windows launch with javaw.exe so no console window appears. */
  static guiBinary(javaPath: string): string {
    if (!isWin) return javaPath;
    return javaPath.replace(/java\.exe$/i, 'javaw.exe');
  }

  platformKey(): string {
    const p = currentPlatform();
    if (p.name === 'windows') return p.arch === 'arm64' ? 'windows-arm64' : p.arch === 'x86' ? 'windows-x86' : 'windows-x64';
    if (p.name === 'osx') return p.arch === 'arm64' ? 'mac-os-arm64' : 'mac-os';
    return p.arch === 'x86' ? 'linux-i386' : 'linux';
  }

  /** Download Mojang's official runtime for `component` (e.g. java-runtime-delta) and return the java binary. */
  async ensureRuntime(component: string, majorVersion: number): Promise<string> {
    const base = join(this.runtimeDir(), component);
    const bin = process.platform === 'darwin'
      ? join(base, 'jre.bundle', 'Contents', 'Home', 'bin', 'java')
      : join(base, 'bin', javaExe);

    const index = await httpJson<Record<string, Record<string, { manifest: { url: string; sha1: string } ; version: { name: string } }[]>>>(JAVA_RUNTIME_INDEX);
    const entry = index[this.platformKey()]?.[component]?.[0];
    if (!entry) {
      if (await exists(bin)) return bin;
      throw new NovaError('NO_RUNTIME', `Bu platform için Java ${majorVersion} (${component}) bulunamadı. Ayarlardan Java yolunu elle seçin.`);
    }
    const manifest = await httpJson<{ files: Record<string, { type: string; executable?: boolean; downloads?: { raw: { sha1: string; size: number; url: string } } }> }>(entry.manifest.url);
    const tasks: FileTask[] = [];
    const executables: string[] = [];
    for (const [rel, f] of Object.entries(manifest.files)) {
      const dest = join(base, ...rel.split('/'));
      if (f.type === 'directory') { await ensureDir(dest); continue; }
      if (f.type !== 'file' || !f.downloads) continue; // links only matter on macOS bundles
      tasks.push({ url: f.downloads.raw.url, dest, sha1: f.downloads.raw.sha1, size: f.downloads.raw.size });
      if (f.executable) executables.push(dest);
    }
    await this.downloads.enqueue(`Java ${majorVersion} (${entry.version.name})`, tasks).done;
    if (!isWin) for (const p of executables) await chmod(p, 0o755).catch(() => {});
    return bin;
  }
}
