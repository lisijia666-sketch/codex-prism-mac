/**
 * Codex Prism — Strict CDP Target Filter for OpenAI Codex Desktop
 * Includes main window & detached chat windows; excludes /avatar-overlay, pet, extension, devtools.
 * Licensed under GPL-3.0-only
 */

export function isEligibleCodexTarget(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  const rawUrl = String(target.url || '').trim();
  if (!rawUrl) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'app:' || parsed.host !== '-') return false;
  if (parsed.pathname !== '/index.html' && parsed.pathname !== '/detached-window.html') return false;
  const initialRoute = parsed.searchParams.get('initialRoute') || '';
  if (initialRoute.startsWith('/avatar-overlay')) return false;
  return true;
}
