'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { appId, start, stop } = require('../src/app.cjs');
const {
  settings,
  inspect,
  desktop,
  originalFor,
  installHelper,
  uninstall,
} = require('../scripts/install.cjs');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'Excalidraw test '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dirs = settings({ HOME: home });
  for (const dir of [dirs.appDir, dirs.profile]) fs.mkdirSync(dir, { recursive: true });
  const original =
    '[Desktop Entry]\nType=Application\nName=Excalidraw\nExec=/usr/bin/google-chrome "--user-data-dir=' +
    dirs.profile +
    '" --profile-directory=Default --app-id=' +
    appId +
    ' %U\nIcon=test\n';
  fs.writeFileSync(dirs.entry, original);
  const config = {
    root: path.join(home, 'Έγγραφα', 'Δοκιμή 100%'),
    lang: 'el',
    chrome: '/usr/bin/google-chrome',
  };
  return { dirs, original, config };
}
test('install, update and uninstall preserve the launcher, profile and recovery data', (t) => {
  const { dirs, original, config } = fixture(t);
  assert.equal(inspect(dirs).managed, false);
  assert.ok(originalFor(original, dirs.profile));
  for (let i = 0; i < 2; i++) {
    installHelper(dirs, original, config, '/usr/bin/xdg-open');
    const state = inspect(dirs);
    assert.ok(state.managed);
    assert.equal(state.stock, original);
    assert.equal(state.current, desktop(original, dirs, config.root, '/usr/bin/xdg-open'));
    assert.match(state.current, /100%%/);
  }
  const userFiles = [path.join(config.root, 'test.excalidraw'), path.join(dirs.profile, 'test')];
  for (const f of userFiles) fs.writeFileSync(f, 'keep');
  uninstall(dirs, inspect(dirs));
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
  assert.ok(!fs.existsSync(dirs.dest));
  for (const f of userFiles) assert.equal(fs.readFileSync(f, 'utf8'), 'keep');
});
test('a different Chrome profile or unknown directory is left untouched', (t) => {
  const { dirs, original } = fixture(t);
  fs.writeFileSync(dirs.entry, original.replace(dirs.profile, dirs.profile + '-other'));
  assert.throws(() => inspect(dirs), /Another Chrome profile/);
  fs.writeFileSync(dirs.entry, original);
  fs.mkdirSync(dirs.dest);
  const unrelated = path.join(dirs.dest, 'unrelated');
  fs.writeFileSync(unrelated, 'keep');
  assert.throws(() => inspect(dirs), /Unknown installation.*unrelated.*move it aside/);
  assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');
});
test('an interrupted upgrade points to the prior helper without modifying the only backup', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const previous = path.join(dirs.base, '.previous-fixture');
  fs.renameSync(dirs.dest, previous);
  for (const removing of [true, false]) {
    assert.throws(() => inspect(dirs, removing), /original\.desktop\.bak.*\.previous-/);
    assert.equal(fs.existsSync(dirs.dest), false);
    assert.equal(fs.readFileSync(path.join(previous, 'original.desktop.bak'), 'utf8'), original);
  }
  fs.renameSync(previous, dirs.dest);
  assert.equal(inspect(dirs).managed, true);
});
test('a missing launcher backup blocks upgrade and removal with a repair diagnostic', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const entry = fs.readFileSync(dirs.entry, 'utf8');
  fs.renameSync(dirs.original, dirs.original + '.saved');
  for (const removing of [true, false]) {
    assert.throws(() => inspect(dirs, removing), /original\.desktop\.bak.*[Rr]estore/);
    assert.equal(fs.readFileSync(dirs.entry, 'utf8'), entry);
    assert.equal(fs.readFileSync(dirs.original + '.saved', 'utf8'), original);
  }
  fs.renameSync(dirs.original + '.saved', dirs.original);
  assert.equal(inspect(dirs).managed, true);
});
test('a remaining Chrome socket without a lock cannot establish that the profile is idle', (t) => {
  const { dirs } = fixture(t);
  fs.writeFileSync(path.join(dirs.profile, 'SingletonSocket'), '');
  assert.throws(() => inspect(dirs), /Close/);
});
test('reject symlinked desktop files and unsafe command paths', (t) => {
  const { dirs, original } = fixture(t);
  fs.renameSync(dirs.entry, dirs.entry + '.old');
  fs.symlinkSync(dirs.entry + '.old', dirs.entry);
  assert.throws(() => inspect(dirs), /regular file/);
  assert.throws(() => desktop(original, dirs, '/tmp/a\nExec=bad', '/bin/xdg-open'), /Unsupported/);
});
test('profile ownership checks compare complete desktop arguments and the primary entry', (t) => {
  const { dirs, original, config } = fixture(t);
  for (const other of [
    original.replace(dirs.profile, dirs.profile + ' Other'),
    original.replace('=Default', '=Other'),
    original.replace('--app-id=', '--user-data-dir=/other --app-id='),
  ]) {
    assert.equal(originalFor(other, dirs.profile), false);
  }
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const current = fs.readFileSync(dirs.entry, 'utf8');
  const extra = current.split('\n').find((line) => line.startsWith('Exec='));
  fs.writeFileSync(
    dirs.entry,
    original.replace(dirs.profile, '/other') + '[Desktop Action Other]\n' + extra,
  );
  assert.throws(() => inspect(dirs), /Another Chrome profile/);
});
test('a managed entry requires its primary marker, Node and the installed helper path', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const current = fs.readFileSync(dirs.entry, 'utf8');
  for (const [other, diagnostic] of [
    [current.replace(process.execPath, '/other/executable'), /Could not verify the marked ExcaliGuard/],
    [current.replace('X-Excalidraw-Autosave=true', ''), /Another Chrome profile/],
    [current.replace('X-Excalidraw-Autosave=true', '') + 'X-Excalidraw-Autosave=true\n', /Another Chrome profile/],
    [current.replace('launch.cjs', 'other.cjs'), /launcher may have been modified/],
  ]) {
    fs.writeFileSync(dirs.entry, other);
    assert.throws(() => inspect(dirs), diagnostic);
    assert.equal(fs.readFileSync(dirs.entry, 'utf8'), other);
  }
});
test('recognize the original markerless prototype only with matching files', (t) => {
  const { dirs, original, config } = fixture(t);
  fs.mkdirSync(dirs.dest);
  fs.writeFileSync(dirs.original, original);
  const legacy = desktop(original, dirs, config.root, '/usr/bin/xdg-open').replace(
    'X-Excalidraw-Autosave=true\n',
    '',
  );
  fs.writeFileSync(dirs.entry, legacy);
  assert.throws(() => inspect(dirs), /Another Chrome profile/);
  for (const name of ['page.js', 'launch.cjs', 'controller.cjs', 'recovery.cjs', 'README.txt'])
    fs.writeFileSync(path.join(dirs.dest, name), '');
  assert.equal(inspect(dirs).managed, true);
  for (const oldNode of ['/usr/bin/node', '/opt/node-v22', '/opt/nodejs-22.1.0']) {
    fs.writeFileSync(dirs.entry, legacy.replace(process.execPath, oldNode));
    assert.equal(inspect(dirs).managed, true);
  }
  fs.writeFileSync(dirs.entry, legacy.replace(process.execPath, '/other/executable'));
  assert.throws(() => inspect(dirs), /Another Chrome profile/);
});

test('a recorded Node path can disappear if the launcher and settings still match', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const node = path.join(dirs.home, 'former-node');
  const current = fs.readFileSync(dirs.entry, 'utf8');
  fs.writeFileSync(dirs.entry, current.replace(process.execPath, node));
  fs.writeFileSync(path.join(dirs.dest, 'config.json'), JSON.stringify({ ...config, node }));
  assert.equal(fs.existsSync(node), false);
  assert.equal(inspect(dirs).managed, true);
  assert.equal(inspect(dirs, true).managed, true);
  installHelper(dirs, inspect(dirs).stock, config, '/usr/bin/xdg-open');
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), current);
});
test('marked older installations remain upgradeable and removable after Node moves', (t) => {
  const { dirs, original, config } = fixture(t);
  const oldNode = path.join(dirs.home, 'old Node', 'bin', 'node-v22');
  const configFile = path.join(dirs.dest, 'config.json');
  for (const operation of ['upgrade', 'uninstall']) {
    installHelper(dirs, original, config, '/usr/bin/xdg-open');
    fs.writeFileSync(configFile, JSON.stringify(config));
    const legacy = fs.readFileSync(dirs.entry, 'utf8').replace(process.execPath, oldNode);
    fs.writeFileSync(dirs.entry, legacy);
    assert.ok(!fs.existsSync(oldNode));
    assert.equal(inspect(dirs).managed, true);
    for (const [other, diagnostic] of [
      [legacy.replace(oldNode, 'node'), /Could not verify the marked ExcaliGuard/],
      [legacy.replace(oldNode, '/other/executable'), /Could not verify the marked ExcaliGuard/],
      [legacy.replace('launch.cjs', 'other.cjs'), /Another Chrome profile/],
      [legacy.replace('X-Excalidraw-Autosave=true', ''), /Another Chrome profile/],
    ]) {
      fs.writeFileSync(dirs.entry, other);
      assert.throws(() => inspect(dirs), diagnostic);
      assert.equal(fs.readFileSync(dirs.entry, 'utf8'), other);
    }
    fs.writeFileSync(dirs.entry, legacy);
    const helper = path.join(dirs.dest, 'page.cjs');
    fs.renameSync(helper, helper + '.old');
    assert.throws(() => inspect(dirs), /Could not verify the marked ExcaliGuard/);
    assert.equal(fs.readFileSync(dirs.entry, 'utf8'), legacy);
    fs.renameSync(helper + '.old', helper);
    if (operation === 'upgrade') {
      installHelper(dirs, inspect(dirs).stock, config, '/usr/bin/xdg-open');
      assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).node, process.execPath);
      assert.equal(inspect(dirs).managed, true);
    } else {
      uninstall(dirs, inspect(dirs));
      assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
    }
  }
});
test('malformed or invalid managed configuration fails closed with a specific diagnostic', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const configFile = path.join(dirs.dest, 'config.json');
  const current = fs.readFileSync(dirs.entry, 'utf8');
  for (const invalid of [
    '{', 'null', '[]', '{}',
    JSON.stringify({ ...config, node: '' }),
    JSON.stringify({ ...config, root: 'relative/path' }),
    ...['root', 'chrome', 'node'].map((key) => JSON.stringify({ ...config, [key]: '/bad\0path' })),
  ]) {
    fs.writeFileSync(configFile, invalid);
    assert.throws(() => inspect(dirs), /Invalid helper config\.json/);
    assert.equal(fs.readFileSync(dirs.entry, 'utf8'), current);
    assert.equal(fs.readFileSync(configFile, 'utf8'), invalid);
    assert.equal(fs.readFileSync(dirs.original, 'utf8'), original);
  }
  fs.rmSync(configFile);
  assert.throws(() => inspect(dirs), /Missing helper config\.json/);
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), current);
});

test('a stale Chrome socket blocks only while its recorded process may be running', (t) => {
  const { dirs } = fixture(t);
  const lock = path.join(dirs.profile, 'SingletonLock');
  fs.writeFileSync(path.join(dirs.profile, 'SingletonSocket'), '');
  const gone = process.pid + 1;
  const probes = [];
  t.mock.method(process, 'kill', (pid, signal) => {
    probes.push([pid, signal]);
    if (pid === gone) throw Object.assign(Error('no such process'), { code: 'ESRCH' });
    return true;
  });
  for (const [target, blocked] of [
    [os.hostname() + '-' + process.pid, true],
    ['another-host-' + gone, true],
    [os.hostname() + '-unknown', true],
    [os.hostname() + '-' + gone, false],
  ]) {
    fs.rmSync(lock, { force: true });
    fs.symlinkSync(target, lock);
    if (blocked) assert.throws(() => inspect(dirs), /Close the dedicated/, target);
    else assert.equal(inspect(dirs).managed, false);
  }
  assert.deepEqual(probes, [[process.pid, 0], [gone, 0]]);
});
test('insufficient permission to probe the profile owner fails closed with a diagnostic', (t) => {
  const { dirs, original } = fixture(t);
  fs.writeFileSync(path.join(dirs.profile, 'SingletonSocket'), '');
  fs.symlinkSync(os.hostname() + '-42', path.join(dirs.profile, 'SingletonLock'));
  t.mock.method(process, 'kill', () => { throw Object.assign(Error('probe denied'), { code: 'EPERM' }); });
  assert.throws(() => inspect(dirs), /EPERM/);
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
});
test('uninstall restores the verified launcher despite a damaged configuration', (t) => {
  for (const damage of [
    (file) => fs.writeFileSync(file, '{'),
    (file) => {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.writeFileSync(file, JSON.stringify({ ...saved, root: '/bad\0path' }));
    },
    (file) => fs.rmSync(file),
  ]) {
    const { dirs, original, config } = fixture(t);
    installHelper(dirs, original, config, '/usr/bin/xdg-open');
    const current = fs.readFileSync(dirs.entry, 'utf8');
    damage(path.join(dirs.dest, 'config.json'));
    assert.throws(() => inspect(dirs), /helper config\.json/);
    fs.writeFileSync(dirs.entry, current.replace(process.execPath, '/other/executable'));
    assert.throws(() => inspect(dirs, true), /Could not verify the marked ExcaliGuard/);
    fs.writeFileSync(dirs.entry, current);
    uninstall(dirs, inspect(dirs, true));
    assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
    assert.ok(!fs.existsSync(dirs.dest));
    const kept = fs.readdirSync(dirs.base).filter((name) => name.startsWith('.removed-'));
    assert.equal(kept.length, 1, 'keep damaged configuration for the user');
  }
});
test('only the primary desktop group reaches the managed launcher', (t) => {
  const { dirs, original, config } = fixture(t);
  const text = desktop(
    '#!/usr/bin/env xdg-open\n' + original + '\n[X-Other]\nExec=/other\n',
    dirs, config.root, '/usr/bin/xdg-open',
  );
  assert.ok(text.startsWith('#!/usr/bin/env xdg-open\n[Desktop Entry]\n'));
  assert.doesNotMatch(text, /X-Other|\/other/);
  assert.equal(text.match(/^Exec=/gm).length, 2);
});
test('settings require an absolute home directory', () => {
  assert.throws(() => settings({ HOME: 'relative', XDG_DATA_HOME: '/data' }), /HOME must be absolute/);
});
test('a browser that ignores termination is killed and releases its pipes', async (t) => {
  const stdio = ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'];
  const code = "process.on('SIGTERM', () => {}); require('fs').writeSync(4, 'x'); setInterval(() => {}, 1000)";
  const child = spawn(process.execPath, ['-e', code], { stdio });
  t.after(() => child.kill('SIGKILL'));
  await new Promise((resolve) => child.stdio[4].once('data', resolve));
  assert.equal(await stop(child, 200), false);
  assert.equal(child.signalCode, 'SIGKILL');
  assert.ok(child.stdio[3].destroyed && child.stdio[4].destroyed);
  const quick = spawn(process.execPath, ['-e', ''], { stdio });
  assert.equal(await stop(quick), true);
});

test('a browser that fails to spawn requires no termination attempts', async (t) => {
  const { dirs } = fixture(t);
  const child = start(path.join(dirs.home, 'nonexistent-browser'), dirs.profile, []);
  await new Promise((resolve) => child.once('error', resolve));
  const kill = t.mock.method(child, 'kill', () => false);
  assert.equal(await stop(child, 100), true, 'no started process to stop');
  assert.equal(kill.mock.callCount(), 0);
  assert.ok(child.stdio[3].destroyed && child.stdio[4].destroyed);
});

test('installer reports actual spawn failure and preserves existing launcher', {
  skip: process.getuid() === 0 && 'Installer intentionally refuses UID 0 before browser startup',
}, (t) => {
  const { dirs, original } = fixture(t);
  const broken = path.join(dirs.home, 'broken-chrome');
  fs.writeFileSync(broken, '#!/nonexistent-interpreter\n', { mode: 0o700 });
  // The failure is independent of whether the test runner has xdg-utils.
  fs.writeFileSync(path.join(dirs.home, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  const result = spawnSync(process.execPath, [path.join(__dirname, '../scripts/install.cjs')], {
    env: { ...process.env, HOME: dirs.home, XDG_DATA_HOME: path.join(dirs.home, '.local', 'share'),
      CHROME_BIN: broken, DISPLAY: ':fixture', PATH: dirs.home + path.delimiter + process.env.PATH }, encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /spawn .*ENOENT/);
  assert.doesNotMatch(result.stderr, /stopped the process/);
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
});
test('a profile that becomes busy during setup prevents the PWA browser launch', {
  skip: process.getuid() === 0 && 'Installer intentionally refuses UID 0 before browser startup',
}, (t) => {
  const { dirs, original } = fixture(t);
  const script = (name, body) => {
    const file = path.join(dirs.home, name);
    fs.writeFileSync(file, '#!/bin/sh\n' + body + '\n', { mode: 0o700 });
    return file;
  };
  script('xdg-open', 'exit 0');
  // The documents lookup runs after the first profile check.
  script('xdg-user-dir', ': > "$PROFILE/SingletonSocket"');
  const browser = script('fake-chrome', ': > "$HOME/started"');
  const result = spawnSync(process.execPath, [path.join(__dirname, '../scripts/install.cjs')], {
    env: { HOME: dirs.home, PROFILE: dirs.profile, PATH: dirs.home, CHROME_BIN: browser, DISPLAY: ':fixture' },
    encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(result.error);
  assert.ok(fs.existsSync(path.join(dirs.profile, 'SingletonSocket')));
  assert.ok(!fs.existsSync(path.join(dirs.home, 'started')), 'Chrome must not be started');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Close the dedicated/);
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
  assert.ok(!fs.existsSync(dirs.dest));
});
test('a verified backup alone does not count as an active managed launcher', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  fs.renameSync(dirs.entry, dirs.entry + '.saved');
  const state = inspect(dirs);
  assert.equal(state.current, null);
  assert.equal(state.managed, false);
  assert.equal(state.stock, original);
});
test('a failed first install preserves the original launcher and profile without a partial helper', (t) => {
  const { dirs, original, config } = fixture(t);
  const marker = path.join(dirs.profile, 'profile-data');
  fs.writeFileSync(marker, 'preserve');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === dirs.entry) throw Error('simulated launcher failure');
    return rename(from, to);
  });
  assert.throws(
    () => installHelper(dirs, original, config, '/usr/bin/xdg-open'),
    /simulated launcher failure/,
  );
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), original);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'preserve');
  assert.equal(inspect(dirs).managed, false);
  assert.deepEqual(fs.readdirSync(dirs.base), ['chrome']);
  t.mock.restoreAll();
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  assert.equal(inspect(dirs).managed, true);
  assert.equal(fs.readFileSync(dirs.original, 'utf8'), original);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'preserve');
});
test('a failed launcher replacement rolls back a staged upgrade', (t) => {
  const { dirs, original, config } = fixture(t);
  installHelper(dirs, original, config, '/usr/bin/xdg-open');
  const current = fs.readFileSync(dirs.entry, 'utf8');
  const prefs = path.join(dirs.dest, 'config.json');
  const prior = fs.readFileSync(prefs, 'utf8');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === dirs.entry) throw Error('simulated launcher failure');
    return rename(from, to);
  });
  assert.throws(
    () => installHelper(dirs, original, { ...config, lang: 'en' }, '/usr/bin/xdg-open'),
    /simulated launcher failure/,
  );
  assert.equal(fs.readFileSync(dirs.entry, 'utf8'), current);
  assert.equal(fs.readFileSync(prefs, 'utf8'), prior);
  assert.equal(inspect(dirs).stock, original);
  assert.deepEqual(fs.readdirSync(dirs.base).sort(), ['autosave', 'chrome']);
});
