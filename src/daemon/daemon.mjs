/**
 * Codex Prism — Background Daemon
 * Watches Codex DevToolsActivePort, attaches to main/detached windows, handles live config/wallpaper sync,
 * and cleans up cleanly on stop/uninstall.
 * Licensed under GPL-3.0-only
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CdpSession, HOST_BINDING_NAME, listEligiblePages } from '../cdp/transport.mjs';
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_VIDEO_MIMES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  createDefaultConfig,
} from '../config/schema.mjs';
import {
  appendLog,
  atomicWriteFileSync,
  clearWallpaper,
  ensureDataDirs,
  getPaths,
  readConfig,
  readPreviews,
  saveWallpaperBuffer,
  updateConfigPatch,
  writeConfig,
  writeRuntimeState,
} from '../config/store.mjs';
import { adoptBareCodexSync, discoverActiveCodexEndpoint, probeCodexPackage } from '../platform/host.mjs';
import { activeMediaKey, selectWallpaperFile, transferWallpaper } from './wallpaper-media.mjs';
import { compileRuntimeBundle, UPDATE_ACCESS, UI_INSTANCE } from '../runtime/bundle-compiler.mjs';
import { createUpdater } from '../updates/service.mjs';

const POLL_MS = 2500;
const CHUNK_CHARS = 200_000;

// Use one read per poll. Excluded windows can share the main page URL.
export const WINDOW_STATUS = `(() => {
  if (location.protocol!=='app:' || location.host!=='-' ||
      !['/index.html','/detached-window.html'].includes(location.pathname) ||
      new URLSearchParams(location.search).get('initialRoute')?.startsWith('/avatar-overlay') ||
      ['extension','avatar','pet'].includes(document.documentElement?.dataset.codexWindowType)) return 'skip';
  if(document.readyState==='loading' || !document.getElementById('root'))return 'pending';
  return typeof window[${JSON.stringify(HOST_BINDING_NAME)}]==='function' &&
    window.__codexPrismInstance===${JSON.stringify(UI_INSTANCE)} &&
    typeof window.__codexPrismUpdateState==='function' &&
    typeof window.__codexPrismApplyHostState==='function' &&
    document.getElementById('codex-prism-dock-host') && window.__codexPrismVersion || '';
})()`;

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

export function readExistingDaemonPid(homeDir = os.homedir()) {
  const { pidFile } = getPaths(homeDir);
  try {
    if (!fs.existsSync(pidFile)) return 0;
    const pid = Number.parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
    return isPidAlive(pid) ? pid : 0;
  } catch {
    return 0;
  }
}

// A stale PID can belong to another process. Only request cooperative shutdown.
export async function stopDaemonAndWait(timeoutMs=15000, homeDir=os.homedir()) {
  const paths=ensureDataDirs(homeDir);
  const pid=readExistingDaemonPid(homeDir);
  if(!pid) return {stopped:true,wasRunning:false};
  atomicWriteFileSync(paths.stopFlagFile,String(Date.now())+'\n');
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline){
    if(!readExistingDaemonPid(homeDir)) return {stopped:true,wasRunning:true,pid};
    await new Promise(r=>setTimeout(r,200));
  }
  throw Error('Prism shutdown timed out. Installation and removal stopped. No process was killed.');
}

export async function runDaemon({ homeDir = os.homedir() } = {}) {
  const paths = ensureDataDirs(homeDir);
  const existingPid = readExistingDaemonPid(homeDir);
  if (existingPid && existingPid !== process.pid) {
    return { ok: true, alreadyRunning: true, pid: existingPid };
  }
  if (fs.existsSync(paths.stopFlagFile)) fs.unlinkSync(paths.stopFlagFile);
  atomicWriteFileSync(paths.pidFile, `${process.pid}\n`);

  let stopping = false;
  const sessions = new Map(); // targetId -> { session, pushedRevision, pushedMediaKey }
  const uploads = new WeakMap();
  let lastEndpoint = '', lastBundle, lastState = '', stateTime = 0;
  function report(state) {
    const value=JSON.stringify(state);
    if(value===lastState && Date.now()-stateTime<60000)return;
    writeRuntimeState(state,homeDir);
    lastState=value;stateTime=Date.now();
  }
  function showUpdate(entry,state,restore=false){
    return entry.session.evaluate('window.__codexPrismUpdateState?.('+JSON.stringify(state)+','+restore+')')
      .catch(()=>{});
  }
  const updater=createUpdater({homeDir,notify(state,restore){
    for(const entry of sessions.values()) if(entry.ready && !entry.session.closed) {
      showUpdate(entry,state,entry===restore && !!entry.reopen);
    }
  }});
  let lastBareCheckAt = 0;
  let bareCodexRunning = false;
  let configRev = '';

  function computeConfigRev(cfg) {
    return crypto.createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0, 12);
  }

  const currentMediaKey = cfg => activeMediaKey(cfg, homeDir);

  // Serialize the chunk stream per window. Initial sync, a gallery click and a
  // poll can otherwise interleave chunks in the same renderer buffer.
  function pushStateToSession(entry, cfg, forceMedia = false) {
    const queued = entry.sync;
    const send = () => {
      if (entry.session.closed || stopping) return;
      return deliver(entry, queued ? readConfig(homeDir) : cfg, forceMedia);
    };
    const pending = (queued || Promise.resolve()).then(send);
    const clear = () => { if (entry.sync === pending) entry.sync = null; };
    pending.then(clear, clear);
    entry.sync = pending;
    return pending;
  }

  async function deliver(entry, cfg, forceMedia) {
    const { session } = entry;
    const rev = computeConfigRev(cfg);
    const mKey = currentMediaKey(cfg);
    const needMedia = forceMedia || entry.pushedMediaKey !== mKey;

    if (needMedia && mKey) await transferWallpaper(session, cfg, homeDir);

    const libraryKey = cfg.wallpaper.library.map(x => x.file).join('|');
    const payloadCfg = { ...cfg, _revision: rev };
    if (forceMedia || entry.libraryKey !== libraryKey) payloadCfg._thumbs = readPreviews(cfg.wallpaper, homeDir);
    const applied=await session.evaluate(
      `window.__codexPrismApplyHostState && window.__codexPrismApplyHostState(${JSON.stringify(payloadCfg)}, ${JSON.stringify(needMedia)})`,
      { awaitPromise: true, timeoutMs: 15000 }
    );
    if(applied!==true)throw Error('Renderer did not accept Prism state');
    entry.libraryKey = libraryKey;
    entry.pushedRevision = rev;
    entry.pushedMediaKey = mKey;
  }

  async function broadcastState(cfg, { forceMedia = false, skipEntry = null } = {}) {
    for (const entry of sessions.values()) {
      if (entry === skipEntry || entry.session.closed || !entry.ready || entry.attaching) continue;
      try {
        await pushStateToSession(entry, cfg, forceMedia);
      } catch (err) {
        appendLog(`Broadcast sync warning: ${err?.message || err}`, homeDir);
      }
    }
  }

  function handleBindingPayload(entry, rawPayload) {
    let msg;
    try {
      msg = JSON.parse(rawPayload);
    } catch {
      return;
    }
    const type = String(msg?.type || '');
    if (!entry.ready || entry.session.closed || stopping) return;
    if (type==='uiUpdate') {
      if(!stopping && !entry.attaching && !entry.session.closed && msg.access===UPDATE_ACCESS) {
        updater.command(entry,msg).catch(()=>{});
      }
      return;
    }
    if (type === 'requestSync') {
      if (entry.attaching) return;
      const cfg = readConfig(homeDir);
      showUpdate(entry,updater.state());
      pushStateToSession(entry, cfg, true).catch((err) => {
        appendLog(`Initial sync warning: ${err?.message || err}`, homeDir);
      });
      return;
    }
    if (type === 'patchConfig') {
      const patch = msg.patch;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      if (patch.wallpaper && typeof patch.wallpaper !== 'object') return;
      if (patch.wallpaper) {
        const { wallpaper } = readConfig(homeDir);
        selectWallpaperFile(wallpaper, patch.wallpaper);
      }
      const nextCfg = updateConfigPatch(patch, homeDir);
      configRev = computeConfigRev(nextCfg);
      const mediaChange = currentMediaKey(nextCfg) !== entry.pushedMediaKey;
      if (!mediaChange && !entry.sync) entry.pushedRevision = configRev;
      broadcastState(nextCfg, { skipEntry: mediaChange || entry.sync ? null : entry }).catch(() => {});
      return;
    }
    if (type === 'resetConfig') {
      const cur = readConfig(homeDir);
      const def = createDefaultConfig();
      // Preserve imported wallpaper reference unless user removes it explicitly
      def.wallpaper = { ...def.wallpaper, file: cur.wallpaper.file, name: cur.wallpaper.name, mime: cur.wallpaper.mime, kind: cur.wallpaper.kind, library: cur.wallpaper.library, favorites: cur.wallpaper.favorites, recent: cur.wallpaper.recent, enabled: false };
      const nextCfg = writeConfig(def, homeDir);
      configRev = computeConfigRev(nextCfg);
      broadcastState(nextCfg, { forceMedia: false }).catch(() => {});
      return;
    }
    if (type === 'wallpaperClear') {
      const nextCfg = clearWallpaper(homeDir, msg.file);
      configRev = computeConfigRev(nextCfg);
      // Deleting an unrelated import only changes the gallery, not the playing video.
      broadcastState(nextCfg).catch(() => {});
      return;
    }
    if (type === 'wallpaperStart') {
      const id = String(msg.id || '');
      const mime = String(msg.mime || '').toLowerCase();
      const totalChunks = Number(msg.totalChunks || 0);
      if (!id || !Number.isInteger(totalChunks) || (!ALLOWED_IMAGE_MIMES.includes(mime) && !ALLOWED_VIDEO_MIMES.includes(mime)) || totalChunks < 1 || totalChunks > 512) {
        return;
      }
      uploads.set(entry, {
        id, thumb: msg.thumb,
        name: String(msg.name || 'wallpaper').slice(0, 128),
        mime,
        totalChunks,
        chunks: new Array(totalChunks),
        received: 0,
      });
      return;
    }
    if (type === 'wallpaperChunk') {
      const up = uploads.get(entry);
      if (up?.id !== msg.id || msg.data?.length > CHUNK_CHARS) return;
      const idx = Number(msg.index);
      if (!up || !Number.isInteger(idx) || idx < 0 || idx >= up.totalChunks || typeof msg.data !== 'string') return;
      if (up.chunks[idx] === undefined) up.received += 1;
      up.chunks[idx] = msg.data;
      return;
    }
    if (type === 'wallpaperCommit') {
      const id = String(msg.id || '');
      const up = uploads.get(entry);
      if (up?.id !== id) return;
      uploads.delete(entry);
      if (!up || up.received !== up.totalChunks) return;
      try {
        const buf = Buffer.from(up.chunks.join(''), 'base64');
        const maxBytes = ALLOWED_VIDEO_MIMES.includes(up.mime) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
        if (buf.byteLength === 0 || buf.byteLength > maxBytes) return;
        const saved = saveWallpaperBuffer({ buffer: buf, name: up.name, mime: up.mime, thumb: up.thumb }, homeDir);
        configRev = computeConfigRev(saved.config);
        broadcastState(saved.config, { forceMedia: true }).catch(() => {});
      } catch (err) {
        const reason = err?.message === 'library-full' ? 'full' : 'failed';
        entry.session.evaluate(`window.__codexPrismMediaError?.("${reason}")`).catch(() => {});
        appendLog(`Wallpaper save error: ${err?.message || err}`, homeDir);
      }
    }
  }

  // Serialize UI replacement with wallpaper transfers. A new renderer must
  // report a usable dock, state bridge and the exact expected build.
  async function mount(entry,bundle,cfg) {
    entry.attaching=true;
    try {
      await entry.sync;
      if(stopping || entry.session.closed) throw Error('Window closed');
      await entry.session.installOnNewDocument(bundle.script);
      await entry.session.evaluate(bundle.script,{timeoutMs:10000});
      const live=await entry.session.evaluate(WINDOW_STATUS);
      if(live!==bundle.version || stopping)throw Error('UI health check failed');
      await pushStateToSession(entry,cfg,true);
      if(stopping || entry.session.closed)throw Error('Interrupted');
      entry.bundleVersion=bundle.version;
      await showUpdate(entry,updater.state());
    } finally { entry.attaching=false; }
  }

  async function activate(entry,ui){
    const cfg=readConfig(homeDir);
    const bundle=compileRuntimeBundle(cfg,ui);
    await mount(entry,bundle,cfg);
  }

  async function cleanupAndExit(reason) {
    if (stopping) return;
    stopping = true;
    appendLog(`Daemon stopping (${reason})`, homeDir);
    for (const entry of sessions.values()) {
      try {
        await entry.session.removeOnNewDocument();
        await entry.session.evaluate('typeof window.__codexPrismDispose === "function" && window.__codexPrismDispose(); true;', { timeoutMs: 2500 });
      } catch {}
      entry.session.close();
    }
    sessions.clear();
    writeRuntimeState({
      status: 'stopped',
      daemonPid: null,
      attachedWindows: 0,
      bareCodexRunning: false,
      reason,
    }, homeDir);
    try {
      if (fs.existsSync(paths.pidFile)) {
        const owner = Number.parseInt(fs.readFileSync(paths.pidFile, 'utf8').trim(), 10);
        if (owner === process.pid) fs.unlinkSync(paths.pidFile);
      }
    } catch {}
    process.exit(0);
  }

  process.on('SIGINT', () => cleanupAndExit('SIGINT'));
  process.on('SIGTERM', () => cleanupAndExit('SIGTERM'));

  appendLog(`Codex Prism daemon started (pid=${process.pid})`, homeDir);

  while (!stopping) {
    if (fs.existsSync(paths.stopFlagFile)) {
      try { fs.unlinkSync(paths.stopFlagFile); } catch {}
      await cleanupAndExit('stop-flag');
      break;
    }

    const cfg = readConfig(homeDir);
    const nextCfgRev = computeConfigRev(cfg);
    try {
      lastBundle = compileRuntimeBundle(cfg,updater.ui);
    } catch {
      // Incomplete local upgrade. Leave already mounted windows alone.
      if(!lastBundle){
        report({status:'ui-unavailable',daemonPid:process.pid,attachedWindows:0});
        await new Promise(r=>setTimeout(r,POLL_MS));
        continue;
      }
    }
    let bundleVersion=lastBundle.version;
    let endpoint = await discoverActiveCodexEndpoint({verifyProcessOwner:false});
    if(endpoint.reachable && (endpoint.port+endpoint.wsPath!==lastEndpoint || !sessions.size)) {
      endpoint = await discoverActiveCodexEndpoint({verifyProcessOwner:true});
    }
    const identity=endpoint.reachable?endpoint.port+endpoint.wsPath:'';
    if(identity!==lastEndpoint) {
      for (const entry of sessions.values()) entry.session.close();
      sessions.clear();
      lastEndpoint=identity;
    }
    if (!endpoint.reachable) {
      if(updater.pending)await updater.apply([],activate);
      for (const entry of sessions.values()) entry.session.close();
      sessions.clear();

      // Bare Dock launches on Codex 26.1212 die in bootstrap and leave the dialog up.
      if (Date.now() - lastBareCheckAt > 5000) {
        lastBareCheckAt = Date.now();
        try {
          const info = await probeCodexPackage({ force: true });
          bareCodexRunning = Boolean(info?.bareCodexRunning);
          if (bareCodexRunning && process.platform === 'darwin') {
            const adopted = adoptBareCodexSync();
            if (adopted?.action === 'relaunched') {
              bareCodexRunning = false;
              lastBareCheckAt = 0;
              appendLog(`relaunched dock ChatGPT port=${adopted.activePort || 0}`, homeDir);
            }
          }
        } catch {
          bareCodexRunning = false;
        }
      }

      report({
        status: bareCodexRunning ? 'bare-codex-running' : 'waiting-for-codex',
        daemonPid: process.pid,
        attachedWindows: 0,
        port: 0,
        bundleVersion,
        bareCodexRunning,
      });
    } else {
      bareCodexRunning = false;
      try {
        const pages = await listEligiblePages(endpoint.port);
        const activeIds = new Set(), ready=[];
        let complete=true;
        for (const page of pages) {
          activeIds.add(page.id);
          let entry=sessions.get(page.id);
          try {
            if(!entry || entry.session.closed){
              const session=new CdpSession(page.webSocketDebuggerUrl,endpoint.port);
              entry={session,attaching:false,ready:false,pushedRevision:'',pushedMediaKey:'',bundleVersion:''};
              await session.connect();
              session.onBinding(payload=>handleBindingPayload(entry,payload));
              sessions.set(page.id,entry);
            }
            const live=await entry.session.evaluate(WINDOW_STATUS,{timeoutMs:3000});
            if(live==='skip' || live==='pending'){
              entry.ready=false;
              if(live==='pending')complete=false;
              continue;
            }
            if(!entry.ready || live!==bundleVersion || entry.bundleVersion!==bundleVersion){
              await mount(entry,lastBundle,cfg);
            } else if(nextCfgRev!==configRev || entry.pushedRevision!==nextCfgRev || entry.pushedMediaKey!==currentMediaKey(cfg)){
              await pushStateToSession(entry,cfg);
            }
            entry.ready=true;
            ready.push(entry);
          } catch(err){
            complete=false;
            entry?.session.close();
            sessions.delete(page.id);
            appendLog('UI mount failed: '+(err?.name || 'Error'),homeDir);
          }
        }

        for (const [id, entry] of sessions.entries()) {
          if (!activeIds.has(id)) {
            entry.session.close();
            sessions.delete(id);
          }
        }

        if(updater.pending){
          const entries=complete?ready:[];
          for(const item of entries) {
            item.reopen=await item.session.evaluate(`(() => {const h=document.getElementById('codex-prism-dock-host');return h?.dataset.dockOpen==='1' && h.shadowRoot?.querySelector('#prism-panel')?.dataset.activeTab==='system';})()`).catch(()=>false);
          }
          await updater.apply(entries,activate);
          lastBundle=compileRuntimeBundle(readConfig(homeDir),updater.ui);
          bundleVersion=lastBundle.version;
        }
        configRev = nextCfgRev;
        report({
          status: ready.length ? 'ready' : complete ? 'waiting-for-window' : 'ui-unavailable',
          daemonPid: process.pid,
          attachedWindows: ready.length,
          port: endpoint.port,
          packageFamily: endpoint.packageFamily,
          bundleVersion,
          bareCodexRunning: false,
          uiVersion:updater.state().current,
        });
      } catch (err) {
        if(updater.pending)await updater.apply([],activate);
        appendLog(`Target poll error: ${err?.message || err}`, homeDir);
      }
    }

    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}
