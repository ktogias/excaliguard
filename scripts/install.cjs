'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { setTimeout: pause } = require('node:timers/promises');
const { appId, manifestId, start, stop } = require('../src/app.cjs');
const pipe = require('../src/pipe.cjs');

const runtime = ['app.cjs', 'controller.cjs', 'launch.cjs', 'page.cjs', 'pipe.cjs', 'recovery.cjs'];
const installed = [...runtime, 'config.json', 'original.desktop.bak', 'LICENSE', 'README.md'];

const help = `ExcaliGuard — Excalidraw installer for Linux
  ./install.sh             Install or update for this desktop user
  ./install.sh --check     Check local prerequisites without making changes
  ./install.sh --uninstall Restore the stock PWA launcher and keep drawings

Options
  --lang en|el             Select English or Greek (default: system locale)
  CHROME_BIN               Absolute path to a Google Chrome executable
`;

function command(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {}
  }
}
function settings(env = process.env) {
  const home = env.HOME || os.homedir();
  if (!path.isAbsolute(home)) throw Error('HOME must be absolute.');
  const data = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  if (!path.isAbsolute(data)) throw Error('XDG_DATA_HOME must be absolute.');
  const base = path.join(data, 'excalidraw');
  const appDir = path.join(data, 'applications');
  const profile = path.join(base, 'chrome'),
    dest = path.join(base, 'autosave');
  const entry = path.join(appDir, 'chrome-' + appId + '-Default.desktop');
  return {
    base,
    home,
    profile,
    dest,
    entry,
    appDir,
    original: path.join(dest, 'original.desktop.bak'),
  };
}

function readFile(file) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st) return null;
  if (!st.isFile()) throw Error('Expected a regular file at ' + file);
  return fs.readFileSync(file, 'utf8');
}
function validConfigPath(value) {
  return typeof value === 'string' && path.isAbsolute(value) && !value.includes('\0');
}
function readConfig(dest) {
  const file = path.join(dest, 'config.json');
  const raw = readFile(file);
  if (raw === null) return null;
  let config;
  try {
    config = JSON.parse(raw);
  } catch {
    // Report the file, never the malformed contents.
  }
  if (
    !config || typeof config !== 'object' || Array.isArray(config) ||
    !validConfigPath(config.root) ||
    !['en', 'el'].includes(config.lang) ||
    !validConfigPath(config.chrome) ||
    (Object.hasOwn(config, 'node') && !validConfigPath(config.node))
  ) throw Error('Invalid helper config.json at ' + file + '. Repair it before continuing.');
  return config;
}
function requireDirectory(dir) {
  const st = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (st && !st.isDirectory()) throw Error('Expected a directory at ' + dir);
}
function quote(value) {
  if (/[\x00-\x1f"\\$`]/.test(value)) throw Error('Unsupported character in desktop path.');
  return '"' + value.replaceAll('%', '%%') + '"';
}
function primarySection(text) {
  const sections = text?.split(/^\[Desktop Entry\][ \t]*\r?$/m);
  return sections?.length === 2 ? sections[1].split(/^\[/m)[0] : '';
}
function primaryCommand(text) {
  const section = primarySection(text);
  const lines = section?.split('\n').filter((row) => row.startsWith('Exec='));
  if (lines?.length !== 1) return [];
  // Match whole arguments even when Chrome quotes paths containing spaces.
  const args = lines[0].slice(5).match(/"[^"]*"|[^\s]+/g) || [];
  return args.map((arg) => arg.replace(/^"([^"]*)"$/, '$1').replaceAll('%%', '%'));
}
function originalFor(text, profile) {
  const args = primaryCommand(text);
  function matches(flag, value, optional = false) {
    const options = args.filter((arg) => arg === flag || arg.startsWith(flag + '='));
    if (!options.length) return optional;
    return options.length === 1 && options[0] === flag + '=' + value;
  }
  return (
    matches('--app-id', appId) &&
    matches('--user-data-dir', profile) &&
    matches('--profile-directory', 'Default', true)
  );
}
function desktop(original, dirs, root, opener) {
  const launch =
    'Exec=' + quote(process.execPath) + ' ' + quote(path.join(dirs.dest, 'launch.cjs')) + ' %U';
  // Keep the installed icon, file handlers, and Chrome window class.
  // Drop other groups. Their commands would bypass the helper.
  const header = original.search(/^\[Desktop Entry\]/m);
  const next = original.slice(header + 1).search(/^\[/m);
  const primary = original
    .slice(0, next < 0 ? undefined : header + 1 + next)
    .split('\n')
    .filter((x) => !x.startsWith('Actions=') && !x.startsWith('X-Excalidraw-Autosave='))
    .map((x) => (x.startsWith('Exec=') ? launch : x))
    .join('\n')
    .trimEnd();
  return (
    primary +
    '\nX-Excalidraw-Autosave=true\nActions=Recovery;\n\n' +
    '[Desktop Action Recovery]\nName=Open recovery folder\nName[el]=Άνοιγμα φακέλου ανάκτησης\n' +
    'Exec=' +
    quote(opener) +
    ' ' +
    quote(root) +
    '\n'
  );
}
function legacyNode(executable) {
  // Versions resolved through symlinks may have a versioned basename.
  // Never run the former executable; unrelated names remain rejected.
  if (!path.isAbsolute(executable)) return false;
  if (executable === process.execPath || /^node(?:js)?(?:-v?\d+(?:\.\d+){0,2})?$/.test(path.basename(executable)))
    return true;
  try { return fs.realpathSync(executable) === fs.realpathSync(process.execPath); } catch { return false; }
}
function managedLauncher(current, dest, removing) {
  const args = primaryCommand(current);
  if (args.length !== 3 || args[1] !== path.join(dest, 'launch.cjs') || args[2] !== '%U')
    return false;
  const section = primarySection(current).split('\n');
  const markers = section.filter((line) => line.startsWith('X-Excalidraw-Autosave='));
  if (markers.length) {
    if (markers.length !== 1 || markers[0] !== 'X-Excalidraw-Autosave=true') return false;
    let config;
    try {
      config = readConfig(dest);
      if (!config)
        throw Error('Missing helper config.json at ' + dest + '. Repair it before continuing.');
    } catch (e) {
      // Uninstall only restores the verified stock launcher, so it can rely on
      // the same layout checks as releases that did not record Node.
      if (!removing) throw e;
    }
    const invalid = () => {
      throw Error('Could not verify the marked ExcaliGuard launcher or helper files at ' + dest +
        '. No changes made. Preserve the launcher, profile and recovery copies; see troubleshooting.');
    };
    if (config && Object.hasOwn(config, 'node')) return args[0] === config.node || invalid();
    // Marked releases before the Node field recorded the old executable only
    // in the launcher. It may have been removed during a Node upgrade.
    // Do not execute it; verify the legacy helper layout and launcher identity.
    return (
      legacyNode(args[0]) &&
      section.includes('Actions=Recovery;') &&
      runtime.every((name) =>
        fs.lstatSync(path.join(dest, name), { throwIfNoEntry: false })?.isFile(),
      )
    ) || invalid();
  }
  // The original prototype predates the marker and config.json. Recognize
  // only its own file layout and a recognized absolute old Node executable.
  if (!path.isAbsolute(args[0]) || fs.existsSync(path.join(dest, 'config.json'))) return false;
  const legacy = ['page.js', 'launch.cjs', 'controller.cjs', 'recovery.cjs', 'README.txt'];
  return (
    section.includes('Actions=Recovery;') &&
    legacy.every((name) =>
      fs.lstatSync(path.join(dest, name), { throwIfNoEntry: false })?.isFile(),
    ) &&
    legacyNode(args[0])
  );
}
function profileInUse(profile) {
  if (!fs.existsSync(path.join(profile, 'SingletonSocket'))) return false;
  // Chrome's lock is a symlink to HOSTNAME-PID. Ignore the socket only when that
  // process is certainly gone, as after a crash. Chrome replaces both itself.
  try {
    const lock = fs.readlinkSync(path.join(profile, 'SingletonLock'));
    const split = lock.lastIndexOf('-');
    const pid = lock.slice(split + 1);
    if (lock.slice(0, split) !== os.hostname() || !/^[1-9]\d*$/.test(pid)) return true;
    process.kill(Number(pid), 0);
  } catch (e) {
    // ENOENT on the lock leaves the socket owner unknown. Only ESRCH
    // for a verified local PID establishes that this process has exited.
    if (e.code === 'EPERM' || e.code === 'EACCES')
      throw Error('Cannot verify the Chrome profile owner (' + e.code +
        '). Check profile permissions and close Chrome from the account that owns this profile.');
    return e.code !== 'ESRCH';
  }
  return true;
}
function requireIdleProfile(profile) {
  if (profileInUse(profile))
    throw Error(
      'Close the dedicated Excalidraw application and retry. If it crashed, open and close it once first.',
    );
}
function inspect(dirs, removing = false) {
  const { base, dest, entry, profile, original } = dirs;
  for (const d of [base, dest, profile]) requireDirectory(d);
  const current = readFile(entry),
    stock = readFile(original);
  if (stock !== null && !originalFor(stock, profile))
    throw Error('Unrecognized launcher backup. No changes made.');
  if (stock === null) {
    if (primarySection(current).split('\n').includes('X-Excalidraw-Autosave=true'))
      throw Error('Missing launcher backup ' + original + '. Check .previous-* folders in ' + base +
        ' after an interrupted upgrade. Restore only a verified matching backup. No changes made.');
    if (fs.existsSync(dest))
      throw Error('Unknown installation at ' + dest +
        '. If this directory is unrelated, preserve it and move it aside. Otherwise check for ' +
        'original.desktop.bak in .previous-* folders in ' + base + '. No changes made.');
  }
  const managed = stock !== null && current !== null && managedLauncher(current, dest, removing);
  if (current !== null && !managed && !originalFor(current, profile))
    throw Error('Another Chrome profile may own ' + entry +
      ' or the launcher may have been modified. It will not be overwritten.');
  if (
    fs.existsSync(profile) &&
    !stock &&
    !current &&
    fs.readdirSync(profile).length &&
    !fs.existsSync(path.join(base, '.autosave-profile'))
  )
    throw Error('An existing profile has no matching launcher. Check ' + profile);
  requireIdleProfile(profile);
  return { current, stock, managed };
}

function replaceEntry(dirs, text) {
  const tmp = path.join(dirs.appDir, '.excalidraw-' + randomUUID() + '.desktop');
  fs.writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 });
  try {
    if (command('desktop-file-validate')) {
      const result = spawnSync('desktop-file-validate', [tmp], { encoding: 'utf8' });
      if (result.status !== 0) throw Error(result.stdout + result.stderr);
    }
    fs.renameSync(tmp, dirs.entry);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  if (command('update-desktop-database')) spawnSync('update-desktop-database', [dirs.appDir]);
}
async function installPwa(chrome, profile) {
  // The user may have opened the app during setup. Chrome owns the actual lock.
  requireIdleProfile(profile);
  const browser = start(chrome, profile, ['--no-startup-window']);
  let call;
  try {
    // Wait for the real spawn result before a pipe error can obscure it.
    await once(browser, 'spawn');
    call = pipe(browser, async () => {}, () => {});
    const { product } = await call('Browser.getVersion');
    console.log('Checking the Excalidraw web app with ' + product);
    await pause(900);
    try {
      await call('PWA.getOsAppState', { manifestId });
    } catch (e) {
      if (!/unknown web.app manifest id|not installed/i.test(e.message)) throw e;
      await call(
        'PWA.install',
        { manifestId, installUrlOrBundleUrl: 'https://excalidraw.com/' },
        undefined,
        90000,
      );
    }
    await call('PWA.getOsAppState', { manifestId });
    await call('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
  } finally {
    try {
      if (call) await call('Browser.close', {}, undefined, 4000);
    } catch {}
    if (!(await stop(browser)))
      console.error('Chrome did not close in time, so the installer stopped the process it started.');
  }
}
function retire(dir) {
  // Only remove files we installed. Preserve the original prototype and any extra files.
  const known = fs
    .readdirSync(dir, { withFileTypes: true })
    .every((d) => d.isFile() && installed.includes(d.name));
  if (!known) {
    console.log('Earlier helper files kept at ' + dir);
    return;
  }
  for (const name of installed) fs.rmSync(path.join(dir, name), { force: true });
  fs.rmdirSync(dir);
}
function installHelper(dirs, original, config, opener) {
  const { base, dest } = dirs;
  const stage = fs.mkdtempSync(path.join(base, '.install-'));
  const old = path.join(base, '.previous-' + randomUUID());
  try {
    for (const name of runtime)
      fs.copyFileSync(path.join(__dirname, '..', 'src', name), path.join(stage, name));
    for (const name of ['LICENSE', 'README.md'])
      fs.copyFileSync(path.join(__dirname, '..', name), path.join(stage, name));
    fs.writeFileSync(path.join(stage, 'original.desktop.bak'), original);
    fs.writeFileSync(
      path.join(stage, 'config.json'),
      JSON.stringify({ ...config, node: process.execPath }, null, 2) + '\n',
    );
    const text = desktop(original, dirs, config.root, opener);
    fs.mkdirSync(config.root, { recursive: true, mode: 0o700 });
    if (fs.existsSync(dest)) fs.renameSync(dest, old);
    try {
      fs.renameSync(stage, dest);
      try {
        replaceEntry(dirs, text);
      } catch (e) {
        fs.renameSync(dest, stage);
        throw e;
      }
    } catch (e) {
      if (fs.existsSync(old)) fs.renameSync(old, dest);
      throw e;
    }
  } finally {
    if (fs.existsSync(stage)) retire(stage);
  }
  if (fs.existsSync(old)) retire(old);
}
function uninstall(dirs, state) {
  if (!state.stock) {
    console.log('Autosave is not installed.');
    return;
  }
  if (state.managed || !state.current) replaceEntry(dirs, state.stock);
  let valid = true;
  try {
    valid = !!readConfig(dirs.dest);
  } catch {
    valid = false;
  }
  const removed = path.join(dirs.base, '.removed-' + randomUUID());
  fs.renameSync(dirs.dest, removed);
  // A damaged configuration may be the only record of a custom recovery path.
  if (valid) retire(removed);
  else console.log('Helper configuration missing or invalid. Its files were kept at ' + removed);
  console.log('Autosave removed. The Excalidraw app, profile and recovery copies are intact.');
}
async function main(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help);
    return;
  }
  let mode = 'install',
    lang;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--lang' && ['en', 'el'].includes(args[i + 1])) lang = args[++i];
    else if (mode === 'install' && ['--check', '--uninstall'].includes(args[i])) mode = args[i];
    else throw Error(help);
  }
  if (process.platform !== 'linux' || Number(process.versions.node.split('.')[0]) < 22)
    throw Error('Linux and Node.js 22+ required.');
  if (process.getuid() === 0) throw Error('Run as your regular desktop user, without sudo.');
  process.umask(0o077);
  const dirs = settings();
  const before = inspect(dirs, mode === '--uninstall');
  if (mode === '--uninstall') return uninstall(dirs, before);
  const chrome =
    process.env.CHROME_BIN || command('google-chrome-stable') || command('google-chrome');
  if (!chrome || !path.isAbsolute(chrome))
    throw Error('Install Google Chrome or set CHROME_BIN to its absolute path.');
  fs.accessSync(chrome, fs.constants.X_OK);
  if (!fs.statSync(chrome).isFile()) throw Error('CHROME_BIN must be an executable file.');
  const opener = command('xdg-open');
  if (!opener) throw Error('Install xdg-utils to get xdg-open.');
  const existing = readConfig(dirs.dest);
  const prefs = existing || {};
  const locale = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '';
  const prototype = before.managed && !existing && fs.existsSync(path.join(dirs.dest, 'page.js'));
  lang =
    lang || prefs.lang || (prototype ? 'el' : null) || (/^el([_.-]|$)/i.test(locale) ? 'el' : 'en');
  const documents = spawnSync('xdg-user-dir', ['DOCUMENTS'], { encoding: 'utf8' }).stdout?.trim();
  const parent =
    documents && path.isAbsolute(documents) ? documents : path.join(dirs.home, 'Documents');
  const root =
    prefs.root ||
    path.join(parent, 'Excalidraw', prototype || lang === 'el' ? 'Ανάκτηση' : 'Recovery');
  for (const p of [dirs.dest, process.execPath, root, opener]) quote(p);
  console.log(
    'Chrome     ' +
      chrome +
      '\nProfile    ' +
      dirs.profile +
      '\nRecovery   ' +
      root +
      '\nLanguage   ' +
      lang,
  );
  if (!command('notify-send'))
    console.log('Optional: install notify-send to see desktop warnings about failed recovery.');
  const graphical = !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (mode === '--check') {
    if (!graphical) console.log('No graphical session found. Installation needs one.');
    console.log(
      'Local checks passed. Autosave ' + (before.managed ? 'installed.' : 'not installed.'),
    );
    return;
  }
  if (!graphical)
    throw Error('Run the installer from a graphical desktop session.');
  fs.mkdirSync(dirs.appDir, { recursive: true });
  fs.mkdirSync(dirs.base, { recursive: true });
  fs.mkdirSync(dirs.profile, { recursive: true });
  fs.writeFileSync(path.join(dirs.base, '.autosave-profile'), '', { flag: 'a' });
  // Existing launchers can be upgraded offline without starting Chrome.
  if (
    !before.current ||
    !fs.existsSync(
      path.join(dirs.profile, 'Default', 'Web Applications', 'Manifest Resources', appId),
    )
  )
    await installPwa(chrome, dirs.profile);
  const now = inspect(dirs);
  const original = now.managed ? now.stock : (now.current ?? now.stock);
  if (!originalFor(original, dirs.profile))
    throw Error('Chrome did not create the expected Excalidraw launcher. Check ' + dirs.entry);
  installHelper(dirs, original, { root, lang, chrome }, opener);
  console.log(
    'Installed. Open Excalidraw from the applications menu and draw a shape to verify recovery.',
  );
}
module.exports = { settings, inspect, desktop, originalFor, installHelper, uninstall, main };
if (require.main === module)
  main(process.argv.slice(2)).catch((err) => {
    console.error('ExcaliGuard: ' + err.message);
    process.exitCode = 1;
  });
