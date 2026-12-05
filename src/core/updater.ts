import { compareSemver } from './semver';
import { httpJson, NovaError } from './util';

export interface UpdateInfo {
  version: string;
  notes: string;
  url: string;      // installer download URL
  filename: string;
  size?: number;
}

/**
 * In-app updater. Checks the GitHub Releases of the configured repo for a
 * version newer than the running one. The newest release by semver whose tag
 * (or title/file name) parses to a version wins — tolerant of odd tags.
 */
export class Updater {
  constructor(
    private repo: string,
    private currentVersion: string,
    private apiBase = 'https://api.github.com',
    private platform: NodeJS.Platform = process.platform,
    private arch: string = process.arch,
  ) {}

  async check(): Promise<UpdateInfo | null> {
    if (!this.repo) return null;
    const list = await httpJson<any[]>(`${this.apiBase}/repos/${this.repo}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' }, timeoutMs: 15000,
    });
    let best: UpdateInfo | null = null;
    for (const r of list ?? []) {
      if (r.draft || r.prerelease) continue;
      const asset = pickAsset(r.assets ?? [], this.platform, this.arch);
      if (!asset) continue;
      const version = pickVersion(r.tag_name, r.name, asset.name);
      if (!version) continue;
      if (compareSemver(version, this.currentVersion) <= 0) continue;
      if (best && compareSemver(version, best.version) <= 0) continue;
      best = { version, notes: stripShaLine(String(r.body ?? '')), url: asset.browser_download_url, filename: asset.name, size: asset.size };
    }
    return best;
  }
}

/** Choose the installer asset that matches the running OS/arch. */
function pickAsset(assets: any[], platform: NodeJS.Platform, arch: string): any | undefined {
  if (platform === 'darwin') {
    const dmgs = assets.filter((a) => /\.dmg$/i.test(a.name));
    if (dmgs.length === 0) return undefined;
    const isArm = arch === 'arm64';
    const armDmg = dmgs.find((a) => /arm64|aarch64|apple|silicon/i.test(a.name));
    const intelDmg = dmgs.find((a) => /x64|intel|x86_64/i.test(a.name));
    return (isArm ? (armDmg ?? dmgs[0]) : (intelDmg ?? dmgs[0]));
  }
  // Windows (and anything else): the .exe installer.
  return assets.find((a) => /\.exe$/i.test(a.name));
}

function pickVersion(...candidates: (string | undefined)[]): string | undefined {
  for (const c of candidates) {
    const m = String(c ?? '').match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
    if (m) return m[1];
  }
  return undefined;
}

function stripShaLine(body: string): string {
  return body.replace(/\n*SHA-?256[:\s]+[a-f0-9]{64}\s*/i, '').trim();
}

export { NovaError };
