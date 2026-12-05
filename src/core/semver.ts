export const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** Compare two semver strings. Negative if a < b, positive if a > b. */
export function compareSemver(a: string, b: string): number {
  const [ma, pa] = a.split('-'), [mb, pb] = b.split('-');
  const na = ma.split('.').map(Number), nb = mb.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((na[i] || 0) !== (nb[i] || 0)) return (na[i] || 0) - (nb[i] || 0);
  if (pa && !pb) return -1;
  if (!pa && pb) return 1;
  return (pa ?? '').localeCompare(pb ?? '', undefined, { numeric: true });
}
