/**
 * Codex Prism — platform switch. Windows keeps the MSIX launcher.
 * Licensed under GPL-3.0-only.
 */
import * as macEnv from './mac-codex.mjs';
import * as macLaunch from './mac-launcher.mjs';
import * as winEnv from './codex-env.mjs';
import * as winLaunch from './win-launcher.mjs';

const darwin = process.platform === 'darwin';
const env = darwin ? macEnv : winEnv;
const launch = darwin ? macLaunch : winLaunch;

export const discoverActiveCodexEndpoint = (...args) => env.discoverActiveCodexEndpoint(...args);
export const adoptBareCodexSync = (...args) =>
  typeof env.adoptBareCodexSync === 'function' ? env.adoptBareCodexSync(...args) : { action: 'unsupported' };
export const probeCodexPackage = (...args) => env.probeCodexPackage(...args);
export const probeCodexPackageSync = (...args) => env.probeCodexPackageSync(...args);
export const installEntrypoints = (...args) => launch.installEntrypoints(...args);
export const uninstallEntrypoints = (...args) => launch.uninstallEntrypoints(...args);
export const startDaemonDetached = (...args) => launch.startDaemonDetached(...args);
export const launchCodexAndEnsureDaemon = (...args) => launch.launchCodexAndEnsureDaemon(...args);
export const getScheduledTaskStatus = (...args) => launch.getScheduledTaskStatus(...args);
export const isPrismInstalled = (...args) => launch.isPrismInstalled(...args);
