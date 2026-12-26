/** Unsaved text kept on this device, separately for each person and document. */
const PREFIX = 'nv-unsaved:';
export type Kept<P> = {patch: P; base: string};

export const unsavedKey = (userId: string, document: string) => `${PREFIX}${userId}:${document}`;
export function keep(key: string, value: Kept<unknown> | null) {
  // Storage can be full or blocked. Saving to the server still works without it.
  try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch {}
}
export function kept<P>(key: string): Kept<P> | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as Kept<P> | null; } catch { return null; }
}
export function forgetEverything() {
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key); } catch {}
}
