/**
 * Codex Prism — macOS Codex / ChatGPT.app discovery and loopback CDP.
 * Does not modify the app bundle. Licensed under GPL-3.0-only.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readPortFileDetails } from './codex-env.mjs';

export const BUNDLE_ID = 'com.openai.codex';
export const CDP_ARGS = Object.freeze([
  '--remote-debugging-port=0',
  '--remote-debugging-address=127.0.0.1',
]);
export const ADOPT_MIN_AGE_MS = 8_000;
export const ADOPT_MAX_AGE_MS = 90_000;
export const ADOPT_COOLDOWN_MS = 120_000;

let cachedProbe = null;
let cachedProbeAt = 0;
let cachedApp = null;
let cachedAppAt = 0;
let lastAdoptAt = 0;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function run(cmd, args, timeoutMs = 8000) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
}

export function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

export function parseEtime(text) {
  const match = String(text || '').trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!match) return null;
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const mins = Number(match[3]);
  const secs = Number(match[4]);
  if (mins > 59 || secs > 59) return null;
  return (((days * 24 + hours) * 60 + mins) * 60 + secs) * 1000;
}

export function shouldAdoptBare({
  bare,
  ageMs,
  now,
  lastAt = 0,
  minAgeMs = ADOPT_MIN_AGE_MS,
  maxAgeMs = ADOPT_MAX_AGE_MS,
  cooldownMs = ADOPT_COOLDOWN_MS,
}) {
  if (!bare) return false;
  if (ageMs == null || ageMs < minAgeMs || ageMs > maxAgeMs) return false;
  if (lastAt && now - lastAt < cooldownMs) return false;
  return true;
}

export function isAppCommand(command, appPath) {
  if (!command || !appPath) return false;
  return command.includes(`${appPath}/Contents/`);
}

export function isMainExecutableCommand(command, appPath, exeName) {
  if (!command || !appPath || !exeName) return false;
  const marker = `${appPath}/Contents/MacOS/${exeName}`;
  return command === marker || command.startsWith(`${marker} `);
}

export function portFileCandidates(homeDir = os.homedir()) {
  const support = path.join(homeDir, 'Library', 'Application Support');
  const roots = ['Codex', 'ChatGPT', 'com.openai.codex'];
  const files = [];
  for (const root of roots) {
    files.push(path.join(support, root, 'DevToolsActivePort'));
    files.push(path.join(support, root, 'web', 'Codex', 'DevToolsActivePort'));
  }
  return files;
}

function readInfo(appPath) {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  if (!fs.existsSync(plist)) return null;
  return JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], 4000));
}

export function findCodexApp() {
  if (cachedApp && Date.now() - cachedAppAt < 60000) return cachedApp;
  const home = os.homedir();
  const seeds = [
    '/Applications/Codex.app',
    '/Applications/ChatGPT.app',
    path.join(home, 'Applications', 'Codex.app'),
    path.join(home, 'Applications', 'ChatGPT.app'),
  ];
  try {
    const found = run('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == '${BUNDLE_ID}'`], 5000);
    for (const line of found.split('\n')) {
      const item = line.trim();
      if (item.endsWith('.app')) seeds.push(item);
    }
  } catch {}

  const ranked = [];
  const seen = new Set();
  for (const appPath of seeds) {
    if (!appPath || seen.has(appPath) || !fs.existsSync(appPath)) continue;
    seen.add(appPath);
    let info;
    try {
      info = readInfo(appPath);
    } catch {
      continue;
    }
    if (!info) continue;
    const bundleId = String(info.CFBundleIdentifier || '');
    if (bundleId !== BUNDLE_ID && path.basename(appPath) !== 'Codex.app') continue;
    ranked.push({
      appPath,
      bundleId,
      version: String(info.CFBundleShortVersionString || ''),
      exeName: String(info.CFBundleExecutable || 'ChatGPT'),
      name: String(info.CFBundleName || path.basename(appPath, '.app')),
    });
  }
  ranked.sort((a, b) => Number(b.bundleId === BUNDLE_ID) - Number(a.bundleId === BUNDLE_ID));
  cachedApp = ranked[0] || null;
  cachedAppAt = Date.now();
  return cachedApp;
}

function listProcesses() {
  let out = '';
  try {
    out = run('/bin/ps', ['-ax', '-o', 'pid=,command='], 5000);
  } catch {
    return [];
  }
  const rows = [];
  for (const line of out.split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\S.*)$/);
    if (match) rows.push({ pid: Number(match[1]), command: match[2] });
  }
  return rows;
}

function listLoopbackListeners() {
  let out = '';
  try {
    out = run('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:LISTEN'], 5000);
  } catch (err) {
    out = String(err?.stdout || '');
    if (!out) return [];
  }
  const rows = [];
  for (const line of out.split('\n')) {
    const listen = line.match(/TCP\s+127\.0\.0\.1:(\d+)\s+\(LISTEN\)\s*$/);
    const pid = line.match(/^\S+\s+(\d+)\s+/);
    if (!listen || !pid) continue;
    const port = Number(listen[1]);
    if (port > 0 && port < 65536) rows.push({ pid: Number(pid[1]), port });
  }
  return rows;
}

function appProcesses(app) {
  return listProcesses().filter((row) => isAppCommand(row.command, app.appPath));
}

function mainPids(app) {
  return appProcesses(app)
    .filter((row) => isMainExecutableCommand(row.command, app.appPath, app.exeName))
    .map((row) => row.pid);
}

function processAgeMs(pid) {
  try {
    return parseEtime(run('/bin/ps', ['-p', String(pid), '-o', 'etime='], 2000));
  } catch {
    return null;
  }
}

function waitUntilMainGone(app, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && describeCodexApp({ force: true }).mainProcessCount > 0) sleepSync(200);
  cachedProbe = null;
  return describeCodexApp({ force: true }).mainProcessCount === 0;
}

function signalMainPids(app, signal) {
  for (const pid of mainPids(app)) {
    try { process.kill(pid, signal); } catch {}
  }
}

function findPortFile() {
  for (const file of portFileCandidates()) {
    if (fs.existsSync(file)) return file;
  }
  return '';
}

async function endpointFromPort(port, wsPath, app, portFile) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, {
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const info = await res.json();
    const wsUrl = new URL(String(info?.webSocketDebuggerUrl || ''));
    if (
      wsUrl.protocol !== 'ws:' ||
      wsUrl.hostname !== '127.0.0.1' ||
      wsUrl.username ||
      wsUrl.password ||
      Number(wsUrl.port) !== port ||
      (wsPath && wsUrl.pathname !== wsPath)
    ) {
      return null;
    }
    return {
      reachable: true,
      port,
      wsPath: wsUrl.pathname,
      portFile: portFile || '',
      packageFamily: app.bundleId || app.appPath,
    };
  } catch {
    return null;
  }
}

function ownedPorts(app) {
  const pids = new Set(appProcesses(app).map((row) => row.pid));
  return listLoopbackListeners().filter((row) => pids.has(row.pid));
}

function syncCdpPort(app) {
  const portFile = findPortFile();
  const details = portFile ? readPortFileDetails(portFile) : null;
  const owned = ownedPorts(app);
  const candidates = [];
  if (details && owned.some((row) => row.port === details.port)) candidates.push(details.port);
  for (const row of owned) {
    if (!candidates.includes(row.port)) candidates.push(row.port);
  }
  for (const port of candidates) {
    try {
      const body = run('/usr/bin/curl', ['-sf', '--max-time', '1', `http://127.0.0.1:${port}/json/version`], 2500);
      const info = JSON.parse(body);
      const wsUrl = new URL(String(info?.webSocketDebuggerUrl || ''));
      if (wsUrl.protocol === 'ws:' && wsUrl.hostname === '127.0.0.1' && Number(wsUrl.port) === port) {
        return { port, portFile };
      }
    } catch {}
  }
  return { port: 0, portFile };
}

export function describeCodexApp({ force = false } = {}) {
  if (!force && cachedProbe && Date.now() - cachedProbeAt < 30000) return cachedProbe;
  const app = findCodexApp();
  if (!app) {
    cachedProbe = { ok: false, error: 'codex_not_installed', installed: false };
    cachedProbeAt = Date.now();
    return cachedProbe;
  }
  const procs = appProcesses(app);
  const mainProcessCount = procs.filter((row) => isMainExecutableCommand(row.command, app.appPath, app.exeName)).length;
  const portFile = findPortFile();
  const details = portFile ? readPortFileDetails(portFile) : null;
  const owned = ownedPorts(app);
  const activePort = details && owned.some((row) => row.port === details.port) ? details.port : 0;
  const profileDir = path.join(os.homedir(), 'Library', 'Application Support', 'Codex');
  cachedProbe = {
    ok: true,
    installed: true,
    packageFamily: app.bundleId || BUNDLE_ID,
    packageFullName: app.name,
    version: app.version,
    installLocation: app.appPath,
    appId: app.bundleId || app.appPath,
    executable: path.join(app.appPath, 'Contents', 'MacOS', app.exeName),
    profileDir,
    portFile: portFile || path.join(profileDir, 'DevToolsActivePort'),
    activePort,
    mainProcessCount,
    bareCodexRunning: mainProcessCount > 0 && activePort === 0,
    platform: 'darwin',
  };
  cachedProbeAt = Date.now();
  return cachedProbe;
}

export function probeCodexPackageSync(opts) {
  return describeCodexApp(opts);
}

export async function probeCodexPackage(opts) {
  return describeCodexApp(opts);
}

export async function discoverActiveCodexEndpoint() {
  const app = findCodexApp();
  if (!app) {
    return { reachable: false, port: 0, wsPath: '', portFile: '', packageFamily: '' };
  }
  const portFile = findPortFile();
  const details = portFile ? readPortFileDetails(portFile) : null;
  const owned = ownedPorts(app);
  if (details && owned.some((row) => row.port === details.port)) {
    const hit = await endpointFromPort(details.port, details.wsPath, app, portFile);
    if (hit) return hit;
  }
  for (const row of owned) {
    const hit = await endpointFromPort(row.port, '', app, portFile);
    if (hit) return hit;
  }
  return {
    reachable: false,
    port: 0,
    wsPath: '',
    portFile: portFile || '',
    packageFamily: app.bundleId || '',
  };
}

export function adoptBareCodexSync() {
  const app = findCodexApp();
  if (!app) return { action: 'no-app' };
  cachedProbe = null;
  const info = describeCodexApp({ force: true });
  if (!info.bareCodexRunning) return { action: 'not-bare' };
  const ages = mainPids(app).map(processAgeMs).filter((age) => age != null);
  const ageMs = ages.length ? Math.min(...ages) : null;
  const now = Date.now();
  if (!shouldAdoptBare({ bare: true, ageMs, now, lastAt: lastAdoptAt })) {
    return { action: ageMs != null && ageMs > ADOPT_MAX_AGE_MS ? 'skipped-old' : 'skipped', ageMs };
  }
  lastAdoptAt = now;
  try {
    run('/usr/bin/osascript', ['-e', `tell application id ${JSON.stringify(app.bundleId || BUNDLE_ID)} to quit`], 15000);
  } catch {
    // The failed-start dialog swallows the AppleEvent. Fall through and signal the main pid.
  }
  if (!waitUntilMainGone(app, 4000)) {
    signalMainPids(app, 'SIGTERM');
    if (!waitUntilMainGone(app, 2000)) {
      signalMainPids(app, 'SIGKILL');
      if (!waitUntilMainGone(app, 2000)) return { action: 'quit-timeout', ageMs };
    }
  }
  const launched = launchCodexViaHelperSync();
  return { action: 'relaunched', ageMs, activePort: launched.activePort || 0 };
}

export function launchCodexViaHelperSync() {
  const app = findCodexApp();
  if (!app) return { ok: false, error: 'codex_not_installed' };
  cachedProbe = null;
  const info = describeCodexApp({ force: true });
  if (info.bareCodexRunning) {
    run('/usr/bin/open', [app.appPath], 10000);
    return {
      ok: true,
      action: 'focused_bare',
      bareCodexRunning: true,
      activePort: 0,
      packageFamily: info.packageFamily,
      version: info.version,
      installLocation: app.appPath,
    };
  }
  if (info.mainProcessCount === 0) {
    run('/usr/bin/open', [app.appPath, '--args', ...CDP_ARGS], 15000);
  } else {
    run('/usr/bin/open', [app.appPath], 10000);
  }
  const deadline = Date.now() + 20000;
  let activePort = info.activePort || 0;
  let portFile = info.portFile || '';
  while (Date.now() < deadline && !activePort) {
    sleepSync(250);
    const next = syncCdpPort(app);
    activePort = next.port || 0;
    portFile = next.portFile || portFile;
  }
  return {
    ok: true,
    action: info.mainProcessCount === 0 ? 'launched_with_cdp' : 'focused_existing',
    bareCodexRunning: false,
    activePort,
    portFile,
    packageFamily: info.packageFamily,
    version: info.version,
    installLocation: app.appPath,
  };
}
