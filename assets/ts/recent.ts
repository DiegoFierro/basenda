function read(key: string): string[] {
  try { return JSON.parse(localStorage.getItem(key) ?? "[]") as string[]; } catch { return []; }
}
/** Pone el curso al principio de la lista (cursos abiertos o diccionarios consultados). */
export function rememberRecent(slug: string, key = "basenda:recent"): void {
  try { localStorage.setItem(key, JSON.stringify([slug, ...read(key).filter((s) => s !== slug)])); } catch { /* sin almacenamiento */ }
}
/** Posición de cada curso: menor es más reciente. */
export function recentRank(key = "basenda:recent"): (slug: string) => number {
  const list = read(key);
  return (slug) => { const i = list.indexOf(slug); return i < 0 ? list.length : i; };
}
