'use strict';
// Opt-in integration test. Only synthetic drawings in a temporary Chrome profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');
const { once } = require('node:events');
const connect = require('../src/controller.cjs');
const { start } = require('../src/app.cjs');

async function eventually(fn, ms = 12000) {
  const limit = Date.now() + ms;
  while (Date.now() < limit) {
    const value = await fn();
    if (value) return value;
    await pause(150);
  }
  throw Error('Timed out waiting for ' + fn.toString().slice(0, 120));
}
async function run() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'excalidraw-live-'));
  const root = path.join(temp, 'copies');
  const browser = start(
    process.env.CHROME_BIN || 'google-chrome-stable',
    path.join(temp, 'chrome'),
    ['--headless', '--window-size=1280,800', '--app=https://excalidraw.com/'],
  );
  const errors = [];
  const done = once(browser, 'exit').catch((err) => errors.push(err.message));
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
    async function rectangle(x) {
      await key('r');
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
    console.log('Ctrl+S, in-place autosave and Save As passed.');
    await evaluate(async () => {
      const writable = await window.testHandles[1].createWritable();
      await writable.write(JSON.stringify({ elements: [] }));
      await writable.close();
    });
    await rectangle(780);
    await eventually(() =>
      evaluate(() =>
        document.getElementById('excalidraw-local-recovery').textContent.includes('File changed'),
      ),
    );
    assert.deepEqual(await counts(), [3, 0]);
    assert.equal(count(recovery.latest), 5);
    assert.equal(count(recovery.previous), 4);
    await call('Target.closeTarget', { targetId: sessions.get(sid) });
    await pause(500);
    assert.equal(count(recovery.latest), 5);
    assert.deepEqual(errors, []);
    console.log('External edit preserved. Recovery files survived window close.');
  } finally {
    try {
      await call('Browser.close', {}, undefined, 3000);
    } catch {}
    await done;
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
