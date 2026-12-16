/** Reads a cookie in the browser; returns null on the server or when the cookie is absent. */
export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const match = document.cookie.split(';').map((item) => item.trim()).find((item) => item.startsWith(prefix));
  if (!match) return null;
  try { return decodeURIComponent(match.slice(prefix.length)); } catch { return match.slice(prefix.length); }
}
