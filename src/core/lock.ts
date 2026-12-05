import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { NovaError } from './util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;
const PARAMS = { N: 16384, r: 8, p: 1 };

export interface PasswordHash { salt: string; hash: string; N: number }

export async function hashPassword(pw: string): Promise<PasswordHash> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 32, PARAMS);
  return { salt: salt.toString('base64'), hash: hash.toString('base64'), N: PARAMS.N };
}

export async function verifyPassword(pw: string, stored: PasswordHash): Promise<boolean> {
  const hash = await scrypt(pw, Buffer.from(stored.salt, 'base64'), 32, { ...PARAMS, N: stored.N });
  const expected = Buffer.from(stored.hash, 'base64');
  return expected.length === hash.length && timingSafeEqual(expected, hash);
}

export const MIN_PASSWORD = 4;

/**
 * Launcher lock: while locked, the RPC dispatcher refuses every method except
 * the few needed to show the lock screen. After 5 wrong attempts unlocking is
 * paused, doubling each time (30 s, 60 s, …).
 */
export class LockState {
  unlocked = false;
  private failures = 0;
  private blockedUntil = 0;

  status(enabled: boolean) {
    return { enabled, locked: enabled && !this.unlocked, retryAfterSeconds: Math.max(0, Math.ceil((this.blockedUntil - Date.now()) / 1000)) };
  }

  async tryUnlock(pw: string, stored: PasswordHash | undefined): Promise<void> {
    if (!stored) { this.unlocked = true; return; }
    if (Date.now() < this.blockedUntil) {
      throw new NovaError('LOCK_WAIT', `Çok fazla hatalı deneme. ${Math.ceil((this.blockedUntil - Date.now()) / 1000)} saniye sonra tekrar deneyin.`);
    }
    if (await verifyPassword(pw, stored)) { this.unlocked = true; this.failures = 0; return; }
    this.failures++;
    if (this.failures >= 5) this.blockedUntil = Date.now() + 30_000 * 2 ** (this.failures - 5);
    throw new NovaError('BAD_PASSWORD', 'Şifre yanlış.');
  }
}

/** Methods callable while the launcher is locked. */
export const LOCK_FREE_METHODS = ['appInfo', 'getLockState', 'unlock', 'resetLockAndAccounts', 'getSettings'] as const;
