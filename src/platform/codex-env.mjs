/**
 * Codex Prism — Dynamic OpenAI Codex Package & CDP Endpoint Discovery
 * Automatically adapts across Store updates without modifying official app files.
 * Licensed under GPL-3.0-only
 */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HELPER_PS1 = path.join(__dirname, 'win-codex-helper.ps1');
const POWERSHELL_EXE = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
);

let cachedProbe = null;
let cachedProbeAt = 0;

function runHelperSync(args, timeoutMs = 10000) {
  const out = execFileSync(
    POWERSHELL_EXE,
    ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER_PS1, ...args],
    { encoding: 'utf8', timeout: timeoutMs, windowsHide: true }
  );
  return JSON.parse(String(out || '').trim() || '{}');
}

async function runHelperAsync(args, timeoutMs = 10000) {
  const { stdout } = await execFileAsync(
    POWERSHELL_EXE,
    ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER_PS1, ...args],
    { encoding: 'utf8', timeout: timeoutMs, windowsHide: true }
  );
  return JSON.parse(String(stdout || '').trim() || '{}');
}

export function probeCodexPackageSync({ force = false } = {}) {
  if (!force && cachedProbe && Date.now() - cachedProbeAt < 30000) {
    return cachedProbe;
  }
  const info = runHelperSync(['-Action', 'probe']);
  cachedProbe = info;
  cachedProbeAt = Date.now();
  return info;
}

export async function probeCodexPackage({ force = false } = {}) {
  if (!force && cachedProbe && Date.now() - cachedProbeAt < 30000) {
    return cachedProbe;
  }
  const info = await runHelperAsync(['-Action', 'probe']);
  cachedProbe = info;
  cachedProbeAt = Date.now();
  return info;
}

export function findPackagedPortFileFast() {
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const packagesDir = path.join(localAppData, 'Packages');
    try {
      const entries = fs.readdirSync(packagesDir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isDirectory() && /^OpenAI\.Codex_/i.test(ent.name)) {
          const candidate = path.join(packagesDir, ent.name, 'LocalCache', 'Roaming', 'Codex', 'web', 'Codex', 'DevToolsActivePort');
          if (fs.existsSync(candidate)) {
            return { portFile: candidate, packageFamily: ent.name };
          }
        }
      }
    } catch {}
  }
  const appData = process.env.APPDATA;
  if (appData) {
    const fallback = path.join(appData, 'Codex', 'web', 'Codex', 'DevToolsActivePort');
    if (fs.existsSync(fallback)) {
      return { portFile: fallback, packageFamily: '' };
    }
  }
  return null;
}

export function readPortFileDetails(portFile) {
  try {
    if (!portFile || !fs.existsSync(portFile)) return null;
    const st = fs.statSync(portFile);
    if (!st.isFile() || st.size > 4096) return null;
    const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const port = /^\d{1,5}$/.test(lines[0]) ? Number(lines[0]) : 0;
    const wsPath = String(lines[1] || '').trim();
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !wsPath.startsWith('/devtools/browser/')) {
      return null;
    }
    return { port, wsPath };
  } catch {
    return null;
  }
}

export async function verifyLoopbackEndpoint(port, expectedWsPath, { verifyProcessOwner = false } = {}) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, {
      redirect:'error', signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return false;
    const info = await res.json();
    const wsUrl = new URL(String(info?.webSocketDebuggerUrl || ''));
    if (
      wsUrl.protocol !== 'ws:' ||
      wsUrl.hostname !== '127.0.0.1' || wsUrl.username || wsUrl.password ||
      Number(wsUrl.port) !== port ||
      (expectedWsPath && wsUrl.pathname !== expectedWsPath)
    ) {
      return false;
    }
    if (verifyProcessOwner) {
      const check = await runHelperAsync(['-Action', 'verify-port', '-Port', String(port)]);
      return Boolean(check?.verified);
    }
    return true;
  } catch {
    return false;
  }
}

export async function discoverActiveCodexEndpoint({ verifyProcessOwner = false } = {}) {
  const fast = findPackagedPortFileFast();
  const details = fast ? readPortFileDetails(fast.portFile) : null;
  if (details) {
    const ok = await verifyLoopbackEndpoint(details.port, details.wsPath, { verifyProcessOwner });
    if (ok) {
      return {
        reachable: true,
        port: details.port,
        wsPath: details.wsPath,
        portFile: fast.portFile,
        packageFamily: fast.packageFamily,
      };
    }
  }
  return {
    reachable: false,
    port: 0,
    wsPath: '',
    portFile: fast?.portFile || '',
    packageFamily: fast?.packageFamily || '',
  };
}

export function launchCodexViaHelperSync() {
  return runHelperSync(['-Action', 'launch'], 15000);
}
