/**
 * Codex Prism — Read-Only Live DOM & CSS Contract Probe for OpenAI Codex Desktop
 * Performs zero DOM mutations and collects zero user chat/credential text.
 * Licensed under GPL-3.0-only
 */
import { pathToFileURL } from 'node:url';
import { CdpSession, listEligiblePages } from '../cdp/transport.mjs';
import { discoverActiveCodexEndpoint } from '../platform/host.mjs';

const REQUIRED_SELECTORS = Object.freeze({
  appShellFrame: '[data-app-shell-frame]',
  appShellSurface: '[data-app-shell-page-surface="true"]',
  appMenuBar: '[data-app-shell-application-menu-bar="true"]',
  appTitlebar: '[data-app-shell-titlebar="true"]',
  composerVariant: '[data-composer-surface-variant]',
  composerEditable: '[data-composer-surface-variant] :is(.ProseMirror, [contenteditable="true"], textarea)',
});

const OPTIONAL_SELECTORS = Object.freeze({
  userBubble: '.bg-user-message, [class*="_compactMessageBubble_"], [class*="_accentedBubble_"]',
  prismStyles: '#codex-prism-styles',
  prismDockHost: '#codex-prism-dock-host',
  prismMascotHost: '#codex-prism-mascot-host',
});

export async function probeCodexCompat({ port = null } = {}) {
  let targetPort = port;
  if (!targetPort) {
    const ep = await discoverActiveCodexEndpoint({ verifyProcessOwner: true });
    if (!ep.reachable) {
      return { ok: false, error: 'codex_cdp_unreachable', message: 'Codex is not running with --remote-debugging-port' };
    }
    targetPort = ep.port;
  }

  const pages = await listEligiblePages(targetPort);
  if (pages.length === 0) {
    return { ok: false, error: 'no_eligible_codex_page', port: targetPort };
  }

  const page = pages[0];
  const session = new CdpSession(page.webSocketDebuggerUrl, targetPort);
  await session.connect();
  try {
    const expr = `(() => {
      const check = (map) => {
        const out = {};
        for (const [k, sel] of Object.entries(map)) {
          out[k] = document.querySelectorAll(sel).length;
        }
        return out;
      };
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        windowType: document.documentElement.getAttribute('data-codex-window-type'),
        windowChrome: document.documentElement.getAttribute('data-codex-window-chrome'),
        prismVersion: window.__codexPrismVersion || null,
        required: check(${JSON.stringify(REQUIRED_SELECTORS)}),
        optional: check(${JSON.stringify(OPTIONAL_SELECTORS)}),
      };
    })()`;
    const res = await session.evaluate(expr);
    const missingRequired = Object.entries(res.required)
      .filter(([key, cnt]) => cnt <= 0 && !(key === 'appMenuBar' && res.windowChrome === 'native'))
      .map(([k]) => k);
    return {
      ok: missingRequired.length === 0,
      port: targetPort,
      pageId: page.id,
      theme: res.theme,
      windowType: res.windowType,
      windowChrome: res.windowChrome || '',
      prismVersion: res.prismVersion,
      required: res.required,
      optional: res.optional,
      missingRequired,
    };
  } finally {
    session.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await probeCodexCompat();
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}
