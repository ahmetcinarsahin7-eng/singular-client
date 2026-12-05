import { delimiter } from 'node:path';
import { ArgValue, Platform, rulesAllow, VersionJson } from '../versions';
import type { InstallResult } from '../install/installer';

export interface LaunchAccount {
  username: string;
  uuid: string;
  accessToken: string;
  xuid?: string;
  userType: 'msa';
}

export interface LaunchInput {
  install: InstallResult;
  gameDir: string;
  account: LaunchAccount;
  memoryMb: number;
  extraJvmArgs: string;
  resolution?: { width: number; height: number; fullscreen: boolean };
  launcherName: string;
  launcherVersion: string;
  clientId: string;
  platform: Platform;
  classpathSeparator?: string;
  librariesDir: string;
}

/** Split a JVM-args string, honoring double quotes. */
export function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] ?? m[2]);
  return out;
}

function expand(values: ArgValue[] | undefined, platform: Platform, features: Record<string, boolean>): string[] {
  const out: string[] = [];
  for (const v of values ?? []) {
    if (typeof v === 'string') { out.push(v); continue; }
    if (!rulesAllow(v.rules, platform, features)) continue;
    out.push(...(Array.isArray(v.value) ? v.value : [v.value]));
  }
  return out;
}

/** Build the full java argument list (everything after the java binary). */
export function buildLaunchArgs(input: LaunchInput): string[] {
  const v: VersionJson = input.install.version;
  const sep = input.classpathSeparator ?? delimiter;
  const features: Record<string, boolean> = {
    is_demo_user: false,
    has_custom_resolution: !!input.resolution && !input.resolution.fullscreen,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };
  const vars: Record<string, string> = {
    auth_player_name: input.account.username,
    version_name: v.id,
    game_directory: input.gameDir,
    assets_root: input.install.assetsRoot,
    game_assets: input.install.gameAssets,
    assets_index_name: input.install.assetIndexId,
    auth_uuid: input.account.uuid,
    auth_access_token: input.account.accessToken,
    auth_session: `token:${input.account.accessToken}:${input.account.uuid}`,
    auth_xuid: input.account.xuid ?? '',
    clientid: input.clientId,
    user_type: input.account.userType,
    user_properties: '{}',
    version_type: input.launcherName,
    natives_directory: input.install.nativesDir,
    launcher_name: input.launcherName,
    launcher_version: input.launcherVersion,
    classpath: dedupe(input.install.classpath).join(sep),
    classpath_separator: sep,
    library_directory: input.librariesDir,
    resolution_width: String(input.resolution?.width ?? 854),
    resolution_height: String(input.resolution?.height ?? 480),
  };
  const sub = (s: string) => s.replace(/\$\{([a-zA-Z_]+)\}/g, (all, k) => (k in vars ? vars[k] : all));

  let jvm: string[];
  let game: string[];
  if (v.arguments) {
    jvm = expand(v.arguments.jvm, input.platform, features);
    game = expand(v.arguments.game, input.platform, features);
  } else {
    // Pre-1.13 format.
    jvm = ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'];
    if (input.platform.name === 'windows') jvm.unshift('-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump');
    if (input.platform.name === 'osx') jvm.unshift('-XstartOnFirstThread');
    game = splitArgs(v.minecraftArguments ?? '');
    if (features.has_custom_resolution) game.push('--width', '${resolution_width}', '--height', '${resolution_height}');
    if (input.resolution?.fullscreen) game.push('--fullscreen');
  }

  const memory = Math.max(512, Math.round(input.memoryMb));
  const pre = [`-Xmx${memory}M`, `-Xms${Math.min(memory, 512)}M`];
  const logging = v.logging?.client
    ? [v.logging.client.argument.replace('${path}', `${input.install.assetsRoot}/log_configs/${v.logging.client.file.id}`)]
    : [];
  const brand = [`-Dminecraft.launcher.brand=${input.launcherName}`, `-Dminecraft.launcher.version=${input.launcherVersion}`];
  // Modern JSONs already set the brand properties via ${launcher_name}; avoid duplicates.
  const hasBrand = jvm.some((a) => a.startsWith('-Dminecraft.launcher.brand'));

  return [
    ...pre,
    ...splitArgs(input.extraJvmArgs),
    ...(hasBrand ? [] : brand),
    ...jvm.map(sub),
    ...logging,
    v.mainClass,
    ...game.map(sub),
  ];
}

function dedupe(paths: string[]): string[] {
  return [...new Set(paths)];
}

/** Hide the access token when showing a command line in logs. */
export function redactArgs(args: string[], token: string): string[] {
  return args.map((a) => (token && a.includes(token) ? a.split(token).join('<gizli>') : a));
}
