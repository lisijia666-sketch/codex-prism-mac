/* Codex Prism · GPL-3.0-only · 2026-12-14
 * Keep the port scoped to one closure. The previous build must dispose before
 * any replacement factories or listeners are created. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Script } from 'node:vm';
import { SPECTRUM, readSpectrumAsset, spectrumPoster } from '../config/spectrum.mjs';
import { readSupportCode, supportImages } from './support-codes.mjs';
import { createDefaultConfig, normalizeConfig, SCENES, HABITATS, MAX_LIBRARY } from '../config/schema.mjs';

const scripts = [
  'optics/spring.js', 'optics/ripple-core.js', 'optics/rim.js', 'optics/caret.js',
  'optics/bond.js', 'optics/winter.js', 'optics/rig.js',
  'optics/color.js', 'optics/glass.js', 'scenes.js', 'spectrum-loop.js', 'reading-frame.js', 'wallpaper-engine.js', 'smooth-caret.js', 'mascot-companion.js',
  'scheduling.js', 'task-signals.js', 'task-feedback.js', 'composer-controls.js', 'conversation.js', 'native-theme.js', 'dock-views.js', 'prism-dock.js', 'runtime-entry.js',
];
const styles = ['theme-styles.css','composer-controls.css','task-feedback.css'];
const dock = ['optics/dock-tokens.css', 'optics/dock-layout.css', 'dock.css'];
export const UI_PARTS = Object.freeze([...scripts,...styles,...dock]);
export const BASE_VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json',import.meta.url),'utf8')).version;
export const UPDATE_ACCESS = crypto.randomBytes(24).toString('hex');
export const UI_INSTANCE=crypto.createHash('sha256').update(UPDATE_ACCESS).digest('hex').slice(0,16);
const cache = new Map();
let lastTemplate;

function readPart(name) {
  const url = new URL(name, import.meta.url);
  const stat = fs.statSync(url);
  const stamp = stat.mtimeMs + '/' + stat.size;
  if (cache.get(name)?.stamp !== stamp) {
    cache.set(name, { stamp, source: fs.readFileSync(url, 'utf8') });
    lastTemplate = null;
  }
  return cache.get(name).source;
}

// Signed updates supply only the fixed list of UI sources. The wrapper, target
// checks, packaged assets and host protocol always come from the installation.
export function compileRuntimeBundle(initialConfig = createDefaultConfig(), update = null) {
  if (!update) UI_PARTS.forEach(readPart);
  if (!lastTemplate || lastTemplate.update !== update) {
    const part = update ? name => update.files[name] : readPart;
    const support = Object.fromEntries(supportImages.map(asset => [asset.key, readSupportCode(asset)]));
    // Ship only the poster to idle windows. The daemon sends the MP4 on selection.
    const jpeg = readSpectrumAsset(spectrumPoster);
    const videoPreview = jpeg ? 'data:image/jpeg;base64,' + jpeg.toString('base64') : '';
    const data = JSON.stringify({ scenes: SCENES, habitats: HABITATS, maxLibrary: MAX_LIBRARY,
      support, spectrum: SPECTRUM, videoPreview });
    const body = `(() => {
      'use strict';
      const win = window, doc = document;
      let de = doc.documentElement;
      if (win.top !== win || location.protocol !== 'app:' || location.host !== '-') return;
      if (!['/index.html', '/detached-window.html'].includes(location.pathname)) return;
      if (new URLSearchParams(location.search).get('initialRoute')?.startsWith('/avatar-overlay')) return;
      const excluded = () => ['extension', 'avatar', 'pet'].includes(de?.dataset.codexWindowType);
      if (excluded()) return;
      const VERSION = '__VERSION__';
      const UI_VERSION = ${JSON.stringify(update?.version || BASE_VERSION)};
      const updateAccess = '__UPDATE_ACCESS__';
      const instance = '__UPDATE_INSTANCE__';
      if (win.__codexPrismVersion === VERSION && win.__codexPrismInstance === instance &&
          doc.getElementById('codex-prism-dock-host')) return;
      win.__codexPrismDispose?.();
      const STYLE_CSS = ${JSON.stringify(styles.map(part).join('\n'))};
      const DOCK_CSS = ${JSON.stringify(dock.map(part).join('\n'))};
      const catalogs = ${data};
      const initial = __CONFIG__;
      ${scripts.map(part).join('\n;\n')}
    })()`;
    const version = crypto.createHash('sha256').update(body).digest('hex').slice(0, 12);
    // Parse before disposing any live renderer. Never run UI code in Node.
    new Script(body);
    lastTemplate = {update,version,body:body.replace('__VERSION__',version)
      .replace('__UPDATE_ACCESS__',UPDATE_ACCESS).replace('__UPDATE_INSTANCE__',UI_INSTANCE)};
  }
  const cfg = JSON.stringify(normalizeConfig(initialConfig));
  // Polls normally see the same settings and version. Keep a single compiled
  // string until either changes, instead of copying the whole UI every tick.
  if (lastTemplate.config !== cfg) {
    lastTemplate.config = cfg;
    lastTemplate.script = lastTemplate.body.replace('__CONFIG__', () => cfg);
  }
  return { version: lastTemplate.version, script: lastTemplate.script };
}
