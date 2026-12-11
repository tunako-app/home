const KEY = 'tunako-home-recents';
const MAX = 6;

export function loadRecents(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((u) => typeof u === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Newest first, no duplicate. Kept in the browser: Home has no server-side history of opened objects. */
export function rememberRecent(urn: string): void {
  const next = [urn, ...loadRecents().filter((u) => u !== urn)].slice(0, MAX);
  localStorage.setItem(KEY, JSON.stringify(next));
}
