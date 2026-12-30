'use strict';
// Opt-in integration test. Only synthetic drawings in a temporary Chrome profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const connect = require('../src/controller.cjs');
const { start, stop } = require('../src/app.cjs');

async function eventually(fn, ms = 12000) {
  const limit = Date.now() + ms;
  while (Date.now() < limit) {
    const value = await fn();
    if (value) return value;
    await pause(150);
  }
  throw Error('Timed out waiting for ' + fn.toString().slice(0, 120));
}
async function run(clearRace = false) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'excalidraw-live-'));
  const root = path.join(temp, 'copies');
  const browser = start(
    process.env.CHROME_BIN || 'google-chrome-stable',
    path.join(temp, 'chrome'),
    ['--headless', '--window-size=1280,800', '--app=https://excalidraw.com/'],
  );
  const errors = [];
  browser.on('error', (err) => errors.push(err.message));
  const { call, documents, sessions } = connect(browser, root, (code) => errors.push(code), 'en');
  try {
    const sid = await eventually(() => documents.keys().next().value, 30000);
    async function evaluate(fn) {
      const response = await call(
        'Runtime.evaluate',
        { expression: '(' + fn.toString() + ')()', awaitPromise: true, returnByValue: true },
        sid,
      );
      if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description);
      return response.result.value;
    }
    await eventually(
      () =>
        evaluate(() => {
          const canvas = document.querySelector('canvas.interactive');
          return (
            !!document.getElementById('excalidraw-local-recovery') &&
            !!canvas &&
            document.elementFromPoint(380, 320) === canvas
          );
        }),
      45000,
    );
    await evaluate(async () => {
      // Exercise Chrome's file handles without opening the real desktop file chooser.
      const dir = await navigator.storage.getDirectory();
      window.testHandles = [];
      window.showSaveFilePicker = async () => {
        const handle = await dir.getFileHandle('Sample-' + testHandles.length + '.excalidraw', {
          create: true,
        });
        testHandles.push(handle);
        return handle;
      };
    });
    const counts = () =>
      evaluate(() =>
        Promise.all(
          window.testHandles.map(async (h) => {
            const file = await h.getFile();
            return JSON.parse(await file.text()).elements.length;
          }),
        ),
      );
    async function key(key, modifiers = 0) {
      for (const type of ['rawKeyDown', 'keyUp']) {
        await call(
          'Input.dispatchKeyEvent',
          {
            type,
            modifiers,
            key,
            code: 'Key' + key.toUpperCase(),
            windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0),
          },
          sid,
        );
      }
      await pause(150);
    }
    async function rectangle(x, tool = 'r') {
      await key(tool);
      for (const [type, dx, dy, buttons] of [
        ['mousePressed', 0, 0, 1],
        ['mouseMoved', 75, 110, 1],
        ['mouseReleased', 75, 110, 0],
      ]) {
        await call(
          'Input.dispatchMouseEvent',
          { type, x: x + dx, y: 320 + dy, buttons, button: 'left', clickCount: 1 },
          sid,
        );
      }
    }
    if (clearRace) {
      // Delay only the helper's post-save fingerprint read, not the editor's
      // save itself. The OPFS handle and all synthetic content are disposable.
      await evaluate(() => {
        const picker = window.showSaveFilePicker;
        window.showSaveFilePicker = async () => {
          const handle = await picker();
          const original = handle.getFile.bind(handle);
          handle.getFile = async () => {
            if (!window.testGateStarted && new Error().stack.includes('at savedMeta')) {
              window.testGateStarted = true;
              await new Promise((resolve) => { window.releaseTestGate = resolve; });
            }
            return original();
          };
          return handle;
        };
      });
    }
    const recovery = documents.get(sid).recovery;
    const count = (f) =>
      f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)).elements.length : 0;
    await rectangle(380);
    await eventually(() => count(recovery.latest) === 1);
    await rectangle(480);
    await eventually(() => count(recovery.latest) === 2);
    assert.equal(count(recovery.previous), 1);
    assert.deepEqual(await counts(), []);
    console.log('Recovered two edits before the first manual save.');
    await key('s', 2);
    if (clearRace) {
      const fileIds = () => evaluate(async () => {
        const file = await FileSystemFileHandle.prototype.getFile.call(window.testHandles[0]);
        return JSON.parse(await file.text()).elements.filter((e) => !e.isDeleted).map((e) => e.id);
      });
      const sceneSize = () => evaluate(() => {
        const root = document.querySelector('.excalidraw-container') || document.querySelector('canvas.interactive');
        const field = Object.keys(root).find((key) => key.startsWith('__reactFiber$'));
        for (let fiber = root[field]; fiber; fiber = fiber.return) {
          const editor = fiber.stateNode;
          if (editor?.api?.getSceneElements && editor.api.getAppState)
            return editor.api.getSceneElements().filter((e) => !e.isDeleted).length;
        }
        return null;
      });
      await eventually(() => evaluate(() => !!window.testGateStarted));
      const before = await fileIds();
      assert.equal(before.length, 2);
      await key('a', 2);
      for (const type of ['rawKeyDown', 'keyUp']) {
        await call('Input.dispatchKeyEvent', {
          type, modifiers: 0, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46,
        }, sid);
      }
      await eventually(async () => (await sceneSize()) === 0);
      // Redraw promptly instead of waiting for a separate empty-scene capture.
      await rectangle(580);
      await eventually(() => count(recovery.latest) === 1);
      await evaluate(() => window.releaseTestGate());
      await pause(4000);
      assert.deepEqual(await fileIds(), before, 'a stale manual save must not overwrite the old drawing');
      await eventually(() => evaluate(() =>
        document.getElementById('excalidraw-local-recovery').textContent === 'Recovery copy ✓'
      ));
      assert.deepEqual(errors, []);
      console.log('Clear and redraw during manual metadata preserved both original file elements.');
      return;
    }
    await eventually(() =>
      evaluate(
        () => document.getElementById('excalidraw-local-recovery').textContent === 'Autosave ✓',
      ),
    );
    assert.deepEqual(await counts(), [2]);
    await rectangle(580);
    await eventually(async () => (await counts())[0] === 3);
    await key('S', 10);
    await eventually(async () => (await counts())[1] === 3);
    await rectangle(680);
    await eventually(async () => (await counts())[1] === 4);
    assert.deepEqual(await counts(), [3, 4]);
    // The file must still match after Excalidraw serializes other element types.
    await rectangle(780, 'a');
    await rectangle(880, 'p');
    await key('t');
    for (const type of ['mousePressed', 'mouseReleased'])
      await call('Input.dispatchMouseEvent', { type, x: 640, y: 540, button: 'left', clickCount: 1 }, sid);
    await pause(200);
    await call('Input.insertText', { text: 'Text' }, sid);
    for (const type of ['rawKeyDown', 'keyUp'])
      await call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sid);
    await eventually(async () => (await counts())[1] === 7);
    await eventually(() =>
      evaluate(
        () => document.getElementById('excalidraw-local-recovery').textContent === 'Autosave ✓',
      ),
    );
    console.log('Ctrl+S, in-place autosave and Save As passed.');
    await evaluate(async () => {
      const writable = await window.testHandles[1].createWritable();
      await writable.write(JSON.stringify({ elements: [] }));
      await writable.close();
    });
    await rectangle(980);
    await eventually(() =>
      evaluate(() =>
        document.getElementById('excalidraw-local-recovery').textContent.includes('File changed'),
      ),
    );
    assert.deepEqual(await counts(), [3, 0]);
    assert.equal(count(recovery.latest), 8);
    assert.equal(count(recovery.previous), 7);
    await call('Target.closeTarget', { targetId: sessions.get(sid) });
    await pause(500);
    assert.equal(count(recovery.latest), 8);
    assert.deepEqual(errors, []);
    console.log('External edit preserved. Recovery files survived window close.');
  } finally {
    try {
      await call('Browser.close', {}, undefined, 3000);
    } catch {}
    await stop(browser);
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
if (process.argv.slice(2).some((arg) => arg !== '--clear-race'))
  throw Error('usage: node scripts/verify-live.cjs [--clear-race]');
run(process.argv.includes('--clear-race')).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
