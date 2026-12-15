import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  isAppCommand,
  isMainExecutableCommand,
  parseEtime,
  portFileCandidates,
  shellQuote,
  shouldAdoptBare,
} from '../src/platform/mac-codex.mjs';

const app = '/Applications/ChatGPT.app';
const exe = `${app}/Contents/MacOS/ChatGPT`;

test('mac process match accepts the main executable and rejects helpers', () => {
  assert.equal(isMainExecutableCommand(exe, app, 'ChatGPT'), true);
  assert.equal(isMainExecutableCommand(`${exe} --remote-debugging-port=0`, app, 'ChatGPT'), true);
  assert.equal(
    isMainExecutableCommand(`${app}/Contents/Frameworks/Codex Framework.framework/Helpers/browser_crashpad_handler`, app, 'ChatGPT'),
    false
  );
  assert.equal(isAppCommand(`${app}/Contents/MacOS/ChatGPT`, app), true);
  assert.equal(isAppCommand('/usr/local/bin/codex', app), false);
});

test('dock launch is adopted only while the bare app is still new', () => {
  assert.equal(parseEtime('00:12'), 12_000);
  assert.equal(parseEtime('01:02:03'), 3_723_000);
  assert.equal(parseEtime('1-01:02:03'), 90_123_000);
  assert.equal(parseEtime(''), null);
  assert.equal(shouldAdoptBare({ bare: true, ageMs: 4_000, now: 200_000, lastAt: 0 }), false);
  assert.equal(shouldAdoptBare({ bare: true, ageMs: 12_000, now: 200_000, lastAt: 0 }), true);
  assert.equal(shouldAdoptBare({ bare: true, ageMs: 12_000, now: 200_000, lastAt: 100_000 }), false);
  assert.equal(shouldAdoptBare({ bare: true, ageMs: 600_000, now: 200_000, lastAt: 0 }), false);
  assert.equal(shouldAdoptBare({ bare: false, ageMs: 4_000, now: 200_000, lastAt: 0 }), false);
});

test('mac port files stay under the Codex support directory', () => {
  const files = portFileCandidates(path.join('home'));
  assert.ok(files.includes(path.join('home', 'Library', 'Application Support', 'Codex', 'DevToolsActivePort')));
  assert.equal(files.some((file) => file.includes('WindowsApps')), false);
  const quoted = "'/opt/Codex Prism'" + "\\'" + "'s.app'";
  assert.equal(shellQuote("/opt/Codex Prism's.app"), quoted);
});
