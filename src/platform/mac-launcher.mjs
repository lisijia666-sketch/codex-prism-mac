/**
 * Codex Prism — macOS launcher, Dock command, and LaunchAgent.
 * Licensed under GPL-3.0-only.
 */
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDefaultConfig } from '../config/schema.mjs';
import { atomicWriteFileSync, ensureDataDirs, getPaths, writeConfig } from '../config/store.mjs';
import { launchCodexViaHelperSync, probeCodexPackageSync, shellQuote } from './mac-codex.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BIN_CLI = path.join(REPO_ROOT, 'bin', 'codex-prism.mjs');
export const LAUNCH_AGENT_LABEL = 'com.codexprism.daemon';

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function launchAgentPath(homeDir = os.homedir()) {
  return path.join(homeDir, 'Library', 'LaunchAgents', `${LAUNCH_AGENT_LABEL}.plist`);
}

function guiDomain() {
  return `gui/${process.getuid()}`;
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPlist(nodeExe, cliPath, homeDir) {
  const paths = getPaths(homeDir);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCH_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodeExe)}</string>
    <string>${xmlEscape(cliPath)}</string>
    <string>daemon</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(REPO_ROOT)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xmlEscape(path.join(paths.root, 'launchd.out.log'))}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(path.join(paths.root, 'launchd.err.log'))}</string>
</dict>
</plist>
`;
}

function writeCommand(filePath, body) {
  atomicWriteFileSync(filePath, body);
  fs.chmodSync(filePath, 0o755);
}

function shortcutPath(homeDir) {
  const applications = path.join(homeDir, 'Applications');
  return fs.existsSync(applications) ? path.join(applications, 'Codex (Prism).command') : '';
}

function readLivePid(homeDir) {
  try {
    const pid = Number.parseInt(fs.readFileSync(getPaths(homeDir).pidFile, 'utf8').trim(), 10);
    if (!Number.isInteger(pid) || pid <= 0) return 0;
    process.kill(pid, 0);
    return pid;
  } catch (err) {
    return err && err.code === 'EPERM' ? -1 : 0;
  }
}

function agentLoaded() {
  try {
    execFileSync('/bin/launchctl', ['print', `${guiDomain()}/${LAUNCH_AGENT_LABEL}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function isPrismInstalled(homeDir = os.homedir()) {
  return fs.existsSync(launchAgentPath(homeDir));
}

export function installEntrypoints(homeDir = os.homedir()) {
  const paths = ensureDataDirs(homeDir);
  const hadConfig = fs.existsSync(paths.configFile);
  const pkg = probeCodexPackageSync({ force: true });
  if (!pkg?.ok) throw new Error(`Codex app unavailable: ${pkg?.error || 'unknown'}`);

  const nodeExe = process.execPath;
  writeCommand(
    path.join(paths.root, 'Codex (Prism).command'),
    `#!/bin/bash\nexec ${shellQuote(nodeExe)} ${shellQuote(BIN_CLI)} launch\n`
  );
  writeCommand(
    path.join(paths.root, 'LaunchOfficialCodex.command'),
    `#!/bin/bash\nopen ${shellQuote(pkg.installLocation)}\n`
  );
  const clickable = shortcutPath(homeDir);
  if (clickable) {
    writeCommand(clickable, `#!/bin/bash\nexec ${shellQuote(nodeExe)} ${shellQuote(BIN_CLI)} launch\n`);
  }

  const plist = launchAgentPath(homeDir);
  fs.mkdirSync(path.dirname(plist), { recursive: true, mode: 0o755 });
  atomicWriteFileSync(plist, buildPlist(nodeExe, BIN_CLI, homeDir));
  const domain = guiDomain();
  try {
    execFileSync('/bin/launchctl', ['bootout', domain, plist], { stdio: 'ignore' });
  } catch {}
  execFileSync('/bin/launchctl', ['bootstrap', domain, plist], { encoding: 'utf8' });
  try {
    execFileSync('/bin/launchctl', ['enable', `${domain}/${LAUNCH_AGENT_LABEL}`], { stdio: 'ignore' });
  } catch {}

  if (!hadConfig) {
    const cfg = createDefaultConfig();
    cfg.darkPalette = 'warm';
    cfg.accent = 'amber';
    cfg.intensity = 81;
    cfg.glassStrength = 58;
    cfg.ripple = 'home';
    cfg.uiFont = 'PingFang SC';
    cfg.wallpaper.enabled = false;
    writeConfig(cfg, homeDir);
  }

  return {
    shortcutPath: clickable || path.join(paths.root, 'Codex (Prism).command'),
    launchAgent: plist,
    launchAgentRegistered: true,
    scheduledTaskRegistered: true,
    registryRunRegistered: false,
    autostartRegistered: true,
    scheduledTask: LAUNCH_AGENT_LABEL,
    packageFamily: pkg.packageFamily,
    codexVersion: pkg.version,
    installLocation: pkg.installLocation,
    preset: hadConfig ? 'kept' : 'warm-amber',
  };
}

export function uninstallEntrypoints({ purge = false } = {}, homeDir = os.homedir()) {
  const paths = getPaths(homeDir);
  const plist = launchAgentPath(homeDir);
  const removed = [];
  try {
    execFileSync('/bin/launchctl', ['bootout', guiDomain(), plist], { stdio: 'ignore' });
    removed.push(`LaunchAgent:${LAUNCH_AGENT_LABEL}`);
  } catch {}
  const files = [
    plist,
    shortcutPath(homeDir),
    path.join(paths.root, 'Codex (Prism).command'),
    path.join(paths.root, 'LaunchOfficialCodex.command'),
    paths.stateFile,
    paths.pidFile,
    paths.stopFlagFile,
    paths.logFile,
    path.join(paths.root, 'ui-update.json'),
  ].filter(Boolean);
  for (const file of files) {
    if (file && fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
        removed.push(file);
      } catch {}
    }
  }
  if (purge && fs.existsSync(paths.root)) {
    fs.rmSync(paths.root, { recursive: true, force: true });
    removed.push(paths.root);
  }
  return { removed, purged: Boolean(purge), taskName: LAUNCH_AGENT_LABEL, shortcutPath: shortcutPath(homeDir) };
}

export function startDaemonDetached(homeDir = os.homedir()) {
  const deadline = Date.now() + (agentLoaded() ? 4000 : 200);
  while (Date.now() < deadline) {
    if (readLivePid(homeDir)) return;
    sleepSync(100);
  }
  if (readLivePid(homeDir)) return;
  const child = spawn(process.execPath, [BIN_CLI, 'daemon'], { detached: true, stdio: 'ignore' });
  child.unref();
}

export function launchCodexAndEnsureDaemon(homeDir = os.homedir()) {
  const launchRes = launchCodexViaHelperSync();
  startDaemonDetached(homeDir);
  return launchRes;
}

export function getScheduledTaskStatus(homeDir = os.homedir()) {
  const plist = launchAgentPath(homeDir);
  const exists = agentLoaded() || fs.existsSync(plist);
  return {
    exists,
    state: agentLoaded() ? 'registered' : fs.existsSync(plist) ? 'installed' : 'missing',
    registryRun: false,
    autostartEnabled: exists,
    launchAgent: plist,
  };
}
