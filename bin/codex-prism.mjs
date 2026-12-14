#!/usr/bin/env node
/**
 * Codex Prism CLI
 * Subcommands: install | uninstall [--purge] | launch | daemon | stop | status | doctor | probe
 * Licensed under GPL-3.0-only
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPaths, readConfig, readRuntimeState } from '../src/config/store.mjs';
import { readExistingDaemonPid, runDaemon, stopDaemonAndWait } from '../src/daemon/daemon.mjs';
import {
  discoverActiveCodexEndpoint,
  getScheduledTaskStatus,
  installEntrypoints,
  isPrismInstalled,
  launchCodexAndEnsureDaemon,
  probeCodexPackage,
  startDaemonDetached,
  uninstallEntrypoints,
} from '../src/platform/host.mjs';
import { resetUi } from '../src/updates/service.mjs';
import { probeCodexCompat } from '../src/tools/probe-codex-compat.mjs';

const args = process.argv.slice(2);
const cmd = args[0] || 'status';
const flags = new Set(args.slice(1));

async function cmdInstall() {
  await stopDaemonAndWait();
  const entry = installEntrypoints();
  readConfig(); // ensure config.json exists
  startDaemonDetached();

  // Wait up to 6s for daemon PID and live attachment
  let daemonPid = 0;
  let state = null;
  for (let i = 0; i < 24; i++) {
    daemonPid = readExistingDaemonPid();
    state = readRuntimeState();
    if (daemonPid && state?.daemonPid===daemonPid && (state.attachedWindows > 0 || state.status === 'waiting-for-codex' || state.status === 'bare-codex-running')) {
      if (state.attachedWindows > 0 || i >= 8) break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  const ok=!!daemonPid && state?.daemonPid===daemonPid && ['ready','waiting-for-codex','waiting-for-window','bare-codex-running'].includes(state.status);
  if(!ok) process.exitCode=1;
  console.log(
    JSON.stringify(
      {
        ...entry,
        ok,
        daemonPid,
        daemonAlive: Boolean(daemonPid),
        state,
      },
      null,
      2
    )
  );
}

async function cmdUninstall() {
  const purge = flags.has('--purge');
  const stopRes = await stopDaemonAndWait();
  const rmRes = uninstallEntrypoints({ purge });
  console.log(JSON.stringify({ ok: true, stop: stopRes, ...rmRes }, null, 2));
}

async function cmdStatus() {
  const paths = getPaths();
  const daemonPid = readExistingDaemonPid();
  const state = readRuntimeState();
  const cfg = fs.existsSync(paths.configFile) ? readConfig() : null;
  const endpoint = await discoverActiveCodexEndpoint({ verifyProcessOwner: true });
  const task = getScheduledTaskStatus();
  console.log(
    JSON.stringify(
      {
        installed: isPrismInstalled(),
        platform: process.platform,
        dataDir: paths.root,
        daemonPid,
        daemonAlive: Boolean(daemonPid),
        scheduledTask: task,
        codexEndpoint: endpoint,
        state,
        wallpaperConfigured: Boolean(cfg?.wallpaper?.file),
        wallpaperEnabled: Boolean(cfg?.wallpaper?.enabled),
      },
      null,
      2
    )
  );
}

async function cmdDoctor() {
  const paths = getPaths();
  const pkg = await probeCodexPackage({ force: true }).catch((err) => ({ ok: false, error: err?.message || String(err) }));
  const endpoint = await discoverActiveCodexEndpoint({ verifyProcessOwner: true });
  const daemonPid = readExistingDaemonPid();
  const state = readRuntimeState();
  const task = getScheduledTaskStatus();
  let probeRes = null;
  if (endpoint.reachable) {
    probeRes = await probeCodexCompat({ port: endpoint.port }).catch((err) => ({ ok: false, error: err?.message || String(err) }));
  }
  console.log(
    JSON.stringify(
      {
        ok: Boolean(pkg?.ok && daemonPid),
        platform: process.platform,
        nodeVersion: process.version,
        package: pkg,
        daemonPid,
        daemonAlive: Boolean(daemonPid),
        scheduledTask: task,
        endpoint,
        state,
        compatProbe: probeRes,
        dataDir: paths.root,
      },
      null,
      2
    )
  );
}

switch (cmd) {
  case 'install':
    await cmdInstall();
    break;
  case 'uninstall':
    await cmdUninstall();
    break;
  case 'launch':
    console.log(JSON.stringify(launchCodexAndEnsureDaemon(), null, 2));
    break;
  case 'daemon':
    await runDaemon();
    break;
  case 'reset-ui': {
    const stopped=await stopDaemonAndWait();
    const reset=resetUi();
    if(stopped.wasRunning)startDaemonDetached();
    console.log(JSON.stringify({reset,restartRequested:stopped.wasRunning}));
    break;
  }
  case 'stop':
    console.log(JSON.stringify(await stopDaemonAndWait(), null, 2));
    break;
  case 'status':
    await cmdStatus();
    break;
  case 'doctor':
    await cmdDoctor();
    break;
  case 'probe': {
    const res = await probeCodexCompat();
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    break;
  }
  default:
    console.log('Usage: node bin/codex-prism.mjs <install|uninstall [--purge]|launch|daemon|stop|reset-ui|status|doctor|probe>');
    break;
}
