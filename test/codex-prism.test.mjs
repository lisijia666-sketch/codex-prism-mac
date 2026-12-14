/**
 * Codex Prism — Unit Test Suite (node:test)
 * Licensed under GPL-3.0-only
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isEligibleCodexTarget } from '../src/cdp/target-filter.mjs';
import { createDefaultConfig, normalizeConfig } from '../src/config/schema.mjs';
import { clearWallpaper, readConfig, saveWallpaperBuffer, updateConfigPatch } from '../src/config/store.mjs';
import { compileRuntimeBundle } from '../src/runtime/bundle-compiler.mjs';
import { runPrivacyAndLicenseGate } from '../src/tools/privacy-gate.mjs';

test('schema normalization clamps ranges and rejects unsafe filenames', () => {
  const norm = normalizeConfig({
    darkPalette: 'invalid',
    wallpaper: {
      enabled: true,
      file: '../../secret.png',
      mime: 'image/png',
      dim: 999,
      blur: -5,
      convOverlay: 120,
    },
    mascot: {
      species: 'dragon_unknown',
      size: 'sm',
    },
  });
  assert.equal(norm.darkPalette, 'obsidian');
  assert.equal(norm.wallpaper.file, '');
  assert.equal(norm.wallpaper.enabled, false);
  assert.equal(norm.wallpaper.kind, 'none');
  assert.equal(norm.wallpaper.dim, 90);
  assert.equal(norm.wallpaper.blur, 0);
  assert.equal(norm.wallpaper.convOverlay, 85);
  assert.equal(norm.mascot.species, 'cat');
  assert.equal(norm.mascot.size, 'sm');
});

test('target filter accepts main & detached windows while rejecting avatar-overlay and devtools', () => {
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'app://-/index.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/1',
    }),
    true
  );
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'app://-/detached-window.html?threadId=123',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/2',
    }),
    true
  );
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'app://-/index.html?initialRoute=/avatar-overlay',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/3',
    }),
    false
  );
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'devtools://devtools/bundled/inspector.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/4',
    }),
    false
  );
});

test('runtime bundle compiles with valid JavaScript syntax and no unresolved placeholders', () => {
  const { version, script } = compileRuntimeBundle(createDefaultConfig());
  assert.match(version, /^[0-9a-f]{12}$/);
  assert.equal(script.includes('__CODEX_PRISM_VERSION__'), false);
  assert.equal(script.includes('__CODEX_PRISM_CSS__'), false);
  assert.equal(script.includes('__CODEX_PRISM_INITIAL_CONFIG__'), false);
  assert.doesNotThrow(() => new Function(script));
});

test('store persists config and wallpaper atomically in isolated temp dir', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-prism-test-'));
  try {
    const def = readConfig(tmpHome);
    assert.equal(def.darkPalette, 'obsidian');

    const patched = updateConfigPatch({ darkPalette: 'warm', mascot: { species: 'whale' } }, tmpHome);
    assert.equal(patched.darkPalette, 'warm');
    assert.equal(patched.mascot.species, 'whale');

    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const saved = saveWallpaperBuffer({ buffer: fakePng, name: 'test.png', mime: 'image/png' }, tmpHome);
    assert.equal(saved.config.wallpaper.enabled, true);
    assert.equal(saved.config.wallpaper.kind, 'image');
    assert.equal(fs.existsSync(saved.target), true);

    const cleared = clearWallpaper(tmpHome);
    assert.equal(cleared.wallpaper.enabled, false);
    assert.equal(cleared.wallpaper.file, '');
    assert.equal(fs.existsSync(saved.target), false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('only pinned public codes and wallpaper assets pass the media check', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-support-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const images = path.join(dir, 'src/runtime/support');
  fs.mkdirSync(images, { recursive: true });
  const original = new URL('../src/runtime/support/wechat.png', import.meta.url);
  fs.copyFileSync(original, path.join(images, 'wechat.png'));
  fs.copyFileSync(original, path.join(images, 'extra.png'));
  fs.writeFileSync(path.join(images, 'alipay.jpg'), 'changed');
  const assets = path.join(dir, 'assets/spectrum');
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(assets, 'Prism-Spectrum.mp4'), 'changed');
  fs.writeFileSync(path.join(assets, 'other.mp4'), 'other');
  const { errors } = runPrivacyAndLicenseGate({ rootDir: dir });
  assert.ok(errors.some(msg => msg.includes('modified wallpaper asset: assets/spectrum/Prism-Spectrum.mp4')));
  assert.ok(errors.some(msg => msg.includes('media artifact inside repository: assets/spectrum/other.mp4')));
  assert.ok(errors.every(msg => !msg.includes('wechat.png')));
  assert.ok(errors.some(msg => msg.includes('modified support image: src/runtime/support/alipay.jpg')));
  assert.ok(errors.some(msg => msg.includes('media artifact inside repository: src/runtime/support/extra.png')));
});

test('privacy and GPL-3.0 compliance gate passes cleanly', () => {
  const res = runPrivacyAndLicenseGate();
  assert.equal(res.ok, true, `Gate errors: ${res.errors.join('; ')}`);
});
