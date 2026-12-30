'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { setImmediate: flush } = require('node:timers/promises');
const install = require('../src/page.cjs');
const { hasImageData, maxScene } = require('../src/recovery.cjs');

// Simulate the editor and advance time explicitly. No network or browser required.
function editor({
  origin = 'https://excalidraw.com', standalone = true, lang = 'en', limit = maxScene,
  beforeSend, afterWrite, saveAs,
} = {}) {
  let now = 10000,
    nextTimer = 0,
    tick;
  const timers = new Map();
  const badge = { style: {}, isConnected: true, setAttribute() {} };
  const events = {},
    writes = [],
    copies = [],
    receipts = [],
    files = {};
  const state = { viewBackgroundColor: '#fff', fileHandle: null };
  const elements = [];
  const file = {
    kind: 'file',
    name: 'Test.excalidraw',
    modified: 1,
    permission: 'granted',
    async queryPermission() {
      return this.permission;
    },
    async getFile() {
      const content = this.content;
      return { lastModified: this.modified, size: 10, text: async () => content };
    },
  };
  const save = {
    async perform(list, s) {
      writes.push(list.length);
      file.content = JSON.stringify({
        type: 'excalidraw', version: 2, elements: list,
        appState: { viewBackgroundColor: s.viewBackgroundColor }, files,
      });
      file.modified++;
      if (afterWrite) await afterWrite(list.length);
      return { appState: { fileHandle: file } };
    },
  };
  const app = {
    props: { isCollaborating: false },
    actionManager: {
      actions: { saveToActiveFile: save, saveFileToDisk: { perform: saveAs || save.perform } },
    },
    api: {
      getSceneElements: () => elements,
      getSceneElementsIncludingDeleted: () => elements,
      getAppState: () => state,
      getFiles: () => files,
      onChange: (fn) => { events.change = fn; return () => {}; },
    },
  };
  const root = { __reactFiber$fixture: { stateNode: app } };
  const doc = {
    hidden: false,
    querySelector: () => root,
    createElement: () => badge,
    body: { append() {} },
    addEventListener(name, fn) {
      events[name] = fn;
    },
  };
  const ctx = {
    document: doc,
    innerWidth: 1000,
    location: { origin, pathname: '/', hash: '' },
    matchMedia: () => ({ matches: standalone }),
    Date: { now: () => now },
    setInterval(fn) {
      tick = fn;
    },
    setTimeout(fn, delay) {
      timers.set(++nextTimer, { fn, due: now + delay });
      return nextTimer;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    addEventListener(name, fn) {
      events[name] = fn;
    },
    send(data) {
      beforeSend?.();
      const split = data.indexOf('\n');
      receipts.push(Number(data.slice(0, split)));
      copies.push(JSON.parse(data.slice(split + 1)));
    },
  };
  ctx.top = ctx.self = ctx.window = ctx;
  const enabled = vm.runInNewContext(
    '(' + install.toString() + ')("control","send",' + JSON.stringify(lang) +
      ',(' + hasImageData.toString() + '),' + limit + ')',
    ctx,
  );
  return {
    ctx,
    state,
    doc,
    app,
    enabled,
    copies,
    writes,
    file,
    elements,
    files,
    badge,
    events,
    ack(index, ok = true) {
      ctx.control.ack(ok, receipts[index]);
    },
    capture(ok = true) {
      const count = copies.length;
      events.pagehide();
      if (copies.length > count) this.ack(count, ok);
    },
    draw(ok = true) {
      elements.push({ type: 'rectangle', id: String(elements.length), version: 1 });
      this.capture(ok);
    },
    async manual() {
      const result = await save.perform(elements, state);
      state.fileHandle = result.appState.fileHandle;
      this.capture();
    },
    async advance(ms, runTimer = true) {
      now += ms;
      if (runTimer) {
        for (const [id, timer] of timers) {
          if (timer.due > now) continue;
          timers.delete(id);
          timer.fn();
        }
        tick();
      }
      await flush();
    },
  };
}

test('standalone Excalidraw is the only supported page', () => {
  assert.equal(editor({ origin: 'https://example.net' }).enabled, false);
  assert.equal(editor({ standalone: false }).enabled, false);
  assert.equal(editor().enabled, true);
});
test('recovery starts before Ctrl+S and ignores selection and blank scenes', async () => {
  const e = editor({ lang: 'el' });
  e.state.fileHandle = e.file;
  e.draw();
  e.state.selectedElementIds = { 0: true };
  e.capture();
  assert.equal(e.copies.length, 1);
  assert.equal(e.badge.textContent, 'Αντίγραφο ανάκτησης ✓');
  await e.advance(5000);
  assert.deepEqual(e.writes, []);
  e.elements.length = 0;
  e.capture();
  assert.equal(e.copies.length, 1);
});
test('manual save arms autosave only after two quiet seconds and a durable copy', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.draw();
  await e.advance(1999);
  assert.deepEqual(e.writes, [1]);
  await e.advance(1);
  assert.deepEqual(e.writes, [1, 2]);
  await e.advance(3000);
  assert.deepEqual(e.writes, [1, 2]);
  e.draw(false);
  await e.advance(3500);
  assert.deepEqual(e.writes, [1, 2]);
});
test('pause blocks the named write and preserves recovery', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.badge.onclick();
  e.draw();
  await e.advance(3000);
  assert.equal(e.copies.length, 2);
  assert.deepEqual(e.writes, [1]);
  e.badge.onclick();
  await e.advance(2100);
  assert.deepEqual(e.writes, [1, 2]);
});
test('external changes, revoked access, switched file, and cross-tab updates disarm writes', async () => {
  for (const change of [
    (e) => e.file.modified++,
    (e) => (e.file.permission = 'denied'),
    (e) => (e.state.fileHandle = { ...e.file }),
    (e) => e.events.storage({ key: 'excalidraw' }),
  ]) {
    const e = editor();
    e.draw();
    await e.manual();
    change(e);
    e.draw();
    await e.advance(3100);
    assert.deepEqual(e.writes, [1]);
    assert.equal(e.copies.length, 2);
  }
});
test('collaboration and view-only sessions are excluded', () => {
  const e = editor();
  e.app.props.isCollaborating = true;
  e.draw();
  e.app.props.isCollaborating = false;
  e.state.viewModeEnabled = true;
  e.draw();
  assert.equal(e.copies.length, 0);
});
test('a deleted image in undo history does not prevent a named save', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.elements.push({ id: 'old', type: 'image', fileId: 'old', isDeleted: true, version: 1 });
  e.draw();
  await e.advance(2500);
  assert.equal(e.copies.at(-1).elements.length, 2);
  assert.equal(e.writes.length, 2);
});
test('only images referenced by the live scene enter the recovery copy', () => {
  const e = editor();
  e.files.image = { dataURL: 'data:image/png;base64,AA==' };
  e.files.unused = { dataURL: 'data:image/png;base64,AA==' };
  e.elements.push({ id: 'i', type: 'image', fileId: 'image', version: 1 });
  e.capture();
  assert.deepEqual(e.copies[0].files, { image: e.files.image });
});
test('a late partial receipt cannot authorize a named save of the complete revision', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.elements.push({ id: 'i', type: 'image', fileId: 'image', version: 1 });
  e.events.pagehide();
  await e.advance(1900);
  assert.deepEqual(e.copies[1].files, {});
  e.files.image = { dataURL: 'data:image/png;base64,AA==' };
  e.events.pagehide();
  e.ack(1);
  await e.advance(3000);
  assert.deepEqual(e.writes, [1]);
  assert.deepEqual(e.copies[2].files, e.files);
  e.ack(2);
  await e.advance(3000);
  assert.deepEqual(e.writes, [1, 2]);
});
test('unusable image references are partial until a usable payload is acknowledged', async () => {
  for (const bad of [42, {}, 'not-a-url', 'data:image/png;base64,', 'data:image/png;base64,  ']) {
    const e = editor();
    e.draw();
    await e.manual();
    e.elements.push({ id: 'i', type: 'image', fileId: 'image', version: 1 });
    e.files.image = { dataURL: bad };
    e.events.pagehide();
    assert.deepEqual(e.copies[1].files, {}, 'bad image must not enter recovery copy');
    assert.match(e.badge.textContent, /Partial/);
    e.files.image = { dataURL: 'data:image/png;base64,AA==' };
    e.events.pagehide();
    e.ack(1);
    await e.advance(3000);
    assert.deepEqual(e.writes, [1], 'stale partial receipt cannot authorize named save');
    assert.deepEqual(e.copies[2].files, e.files);
    e.ack(2);
    await e.advance(3000);
    assert.deepEqual(e.writes, [1, 2]);
  }
});
test('window close submits the final edit even before the prior receipt arrives', () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.beforeunload();
  e.elements[0].version++;
  e.events.pagehide();
  assert.equal(e.copies.length, 2);
  assert.equal(e.copies[1].elements[0].version, 2);
  e.ack(1);
  e.ack(0, false);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('a failed complete write cannot inherit a prior success for the same revision', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.draw();
  e.draw();
  e.elements.pop();
  e.capture(false);
  assert.match(e.badge.textContent, /failed/);
  assert.equal(e.badge.disabled, false);
  await e.advance(3000);
  assert.deepEqual(e.writes, [1]);
  assert.equal(e.copies.at(-1).elements.length, 2);
  e.ack(e.copies.length - 1);
  await e.advance(3000);
  assert.deepEqual(e.writes, [1, 2]);
});
test('a cross-tab change during a manual save prevents rearming after metadata arrives', async () => {
  const e = editor();
  e.draw();
  const original = e.file.getFile;
  e.file.getFile = async () => {
    e.file.getFile = original;
    e.events.storage({ key: 'excalidraw' });
    return original.call(e.file);
  };
  await e.manual();
  e.draw();
  await e.advance(3100);
  assert.deepEqual(e.writes, [1]);
  assert.equal(e.copies.length, 2);
});
test('a newly loaded image reaches disk even when a second image is still missing', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  for (const id of ['one', 'two']) {
    e.elements.push({ id, type: 'image', fileId: id, version: 1 });
  }
  e.capture();
  assert.deepEqual(e.copies[1].files, {});
  e.files.one = { dataURL: 'data:image/png;base64,AA==' };
  e.capture();
  assert.deepEqual(e.copies[2]?.files, e.files);
  e.capture();
  assert.equal(e.copies.length, 3);
  assert.match(e.badge.textContent, /Partial/);
  await e.advance(3100);
  assert.deepEqual(e.writes, [1]);
  e.files.two = { dataURL: 'data:image/png;base64,Ag==' };
  e.capture();
  assert.deepEqual(e.copies[3].files, e.files);
  await e.advance(3100);
  assert.deepEqual(e.writes, [1, 3]);
});
test('a pending image without a file ID cannot enable a named write', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.elements.push({ id: 'i', type: 'image', fileId: null, version: 1 });
  e.capture();
  await e.advance(3100);
  assert.deepEqual(e.writes, [1]);
  assert.match(e.badge.textContent, /Partial/);
});

test('becoming visible waits for missing images; hiding still flushes the latest edit', () => {
  const e = editor();
  e.draw();
  e.doc.hidden = true;
  e.events.visibilitychange();
  e.elements.push({ id: 'i', type: 'image', fileId: 'image', version: 1 });
  e.doc.hidden = false;
  e.events.visibilitychange();
  assert.equal(e.copies.length, 1, 'visible page keeps the image-loading grace period');
  e.files.image = { dataURL: 'data:image/png;base64,AA==' };
  e.events.visibilitychange();
  assert.equal(e.copies.length, 2);
  assert.deepEqual(e.copies[1].files, e.files);
  e.elements.push({ id: 'j', type: 'image', fileId: 'other', version: 1 });
  e.doc.hidden = true;
  e.events.visibilitychange();
  assert.equal(e.copies.length, 3, 'hidden page flushes despite the missing image');
  assert.equal(e.copies[2].elements.length, 3);
});

test('clear and redraw before pending manual metadata completes cannot rearm the old file', async () => {
  const e = editor();
  e.draw();
  e.draw();
  const original = e.file.getFile;
  let release, reached;
  const waiting = new Promise((resolve) => { reached = resolve; });
  e.file.getFile = async () => {
    e.file.getFile = original;
    await new Promise((resolve) => { release = resolve; reached(); });
    return original.call(e.file);
  };
  const saving = e.manual();
  await waiting;
  e.elements.length = 0;
  e.capture();
  e.elements.push({ type: 'rectangle', id: 'replacement', version: 1 });
  e.capture();
  release();
  await saving;
  await e.advance(3100);
  assert.deepEqual(e.writes, [2], 'clear must cancel the pending activation, not just active writes');
  assert.equal(e.copies.at(-1).elements[0].id, 'replacement');
  await e.manual();
  e.draw();
  await e.advance(3100);
  assert.deepEqual(e.writes, [2, 1, 2], 'new explicit save arms autosave again');
});
test('a deliberate first save of an empty drawing can still arm autosave', async () => {
  const e = editor();
  const original = e.file.getFile;
  e.file.getFile = async () => {
    e.file.getFile = original;
    e.capture();
    return original.call(e.file);
  };
  await e.manual();
  e.draw();
  await e.advance(3100);
  assert.deepEqual(e.writes, [0, 1]);
});

test('explicit empty save after clear still arms the new drawing, not a stale attempt', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.elements.length = 0;
  // Do not wait for a separate scheduled capture before the new explicit save.
  await e.manual();
  e.elements.push({ type: 'rectangle', id: 'new', version: 1 });
  e.capture();
  await e.advance(3100);
  assert.deepEqual(e.writes, [1, 0, 1]);
});

test('clear and redraw change events within one capture interval invalidate pending and active writes', async () => {
  for (const pending of [true, false]) {
    const e = editor();
    e.draw(); e.draw();
    let release, reached, saving;
    if (pending) {
      const original = e.file.getFile;
      const waiting = new Promise((resolve) => { reached = resolve; });
      e.file.getFile = async () => {
        e.file.getFile = original;
        await new Promise((resolve) => { release = resolve; reached(); });
        return original.call(e.file);
      };
      saving = e.manual();
      await waiting;
    } else await e.manual();
    e.elements.length = 0;
    e.events.change();
    e.elements.push({ type: 'rectangle', id: 'replacement', version: 1 });
    e.events.change();
    if (pending) { release(); await saving; }
    else e.capture();
    await e.advance(3100);
    assert.deepEqual(e.writes, [2], 'clear must invalidate before debounced capture');
    await e.manual();
    e.draw();
    await e.advance(3100);
    assert.deepEqual(e.writes, [2, 1, 2]);
  }
});

test('failed writes back off, and closing still submits immediately', async () => {
  const e = editor();
  e.draw(false);
  const start = e.copies.length;
  for (let i = 0; i < 120; i++) {
    const count = e.copies.length;
    await e.advance(500);
    if (e.copies.length > count) e.ack(e.copies.length - 1, false);
  }
  const retries = e.copies.length - start;
  assert.ok(retries >= 5 && retries <= 10, 'one minute of failures made ' + retries + ' retries');
  const count = e.copies.length;
  e.capture();
  assert.equal(e.copies.length, count + 1);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
  e.draw();
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('hiding an oversized edit preserves the disk failure retry delay', async () => {
  const e = editor({ limit: 512 });
  e.draw(false);
  e.elements.push({ id: 'large', type: 'text', version: 1, text: 'x'.repeat(512) });
  e.doc.hidden = true;
  e.events.visibilitychange();
  assert.match(e.badge.textContent, /too large/);
  assert.equal(e.copies.length, 1, 'an oversized edit stays out of the pipe when hidden');
  e.elements.pop();
  e.doc.hidden = false;
  e.events.visibilitychange();
  await e.advance(499);
  assert.equal(e.copies.length, 1);
  await e.advance(1);
  assert.equal(e.copies.length, 2);
  e.ack(1, false);
  await e.advance(999);
  assert.equal(e.copies.length, 2);
  await e.advance(1);
  assert.equal(e.copies.length, 3);
  e.ack(2);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('a disk failure during an oversized edit backs off before sending a smaller revision', async () => {
  const e = editor({ limit: 512 });
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.pagehide();
  e.elements.push({ id: 'big', type: 'text', version: 1, text: 'x'.repeat(512) });
  e.events.pagehide();
  e.ack(0, false);
  assert.match(e.badge.textContent, /too large/);
  e.elements.pop();
  e.events.visibilitychange();
  assert.equal(e.copies.length, 1);
  await e.advance(500);
  assert.equal(e.copies.length, 2);
  e.ack(1);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('a throwing browser binding fails immediately and retries with backoff', async () => {
  let attempts = 0;
  const e = editor({ beforeSend() {
    if (++attempts === 1) throw Error('binding disconnected');
  } });
  e.draw();
  assert.match(e.badge.textContent, /failed/);
  assert.equal(e.copies.length, 0);
  await e.advance(499);
  assert.equal(attempts, 1);
  await e.advance(1);
  assert.equal(attempts, 2);
  e.ack(0);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('a missing receipt is reported and the scene is submitted again', async () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.pagehide();
  await e.advance(29000);
  assert.equal(e.copies.length, 1);
  await e.advance(1500);
  assert.match(e.badge.textContent, /failed/);
  await e.advance(1000);
  assert.equal(e.copies.length, 2);
  e.ack(0);
  assert.match(e.badge.textContent, /failed/, 'the abandoned receipt stays invalid');
  e.ack(1);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('oversized edits cannot restart a missing receipt deadline', async () => {
  const e = editor({ limit: 512 });
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.pagehide();
  for (let i = 0; i < 3; i++) {
    await e.advance(9000);
    e.elements.push({ id: 'b', type: 'text', version: 1, text: 'x'.repeat(512) });
    e.events.pagehide();
    assert.match(e.badge.textContent, /too large/);
    e.elements.pop();
    e.elements[0].version++;
    e.events.pagehide();
    e.ack(i);
    await e.advance(1000);
  }
  assert.equal(e.copies.length, 4);
  assert.match(e.badge.textContent, /failed/);
  await e.advance(500);
  e.ack(4);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('an oversized revision keeps its warning even if a previous write times out', async () => {
  const e = editor({ limit: 512 });
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.pagehide();
  e.elements.push({ id: 'b', type: 'text', version: 1, text: 'x'.repeat(512) });
  e.events.pagehide();
  await e.advance(35000);
  assert.equal(e.copies.length, 1);
  assert.match(e.badge.textContent, /too large/);
  e.ack(0);
  assert.match(e.badge.textContent, /too large/);
});
test('a late successful receipt releases a smaller queued edit without waiting for a poll', () => {
  const e = editor({ limit: 512 });
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.pagehide();
  e.elements.push({ id: 'b', type: 'text', version: 1, text: 'x'.repeat(512) });
  e.events.pagehide();
  e.elements.pop();
  e.elements[0].version++;
  e.events.visibilitychange();
  assert.equal(e.copies.length, 1);
  e.ack(0);
  assert.equal(e.copies.length, 2);
  assert.equal(e.copies[1].elements[0].version, 2);
  assert.match(e.badge.textContent, /Saving/);
  e.ack(1);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('a changed drawing hidden before the next timer tick inherits only an unexpired deadline', async () => {
  for (const wait of [29999, 30000, 35000]) {
    const e = editor();
    e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
    e.events.pagehide();
    await e.advance(wait, false);
    e.elements[0].version++;
    e.doc.hidden = true;
    e.events.visibilitychange();
    assert.equal(e.copies.length, 2);
    e.ack(0);
    await e.advance(500);
    e.ack(1);
    if (wait < 30000) assert.match(e.badge.textContent, /failed/);
    else {
      assert.equal(e.badge.textContent, 'Recovery copy ✓');
      await e.advance(16000);
      assert.equal(e.copies.length, 2);
    }
  }
});
test('a smaller edit after an oversized timeout gets its own receipt deadline', async () => {
  for (const runTimer of [true, false]) {
    const e = editor({ limit: 512 });
    e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
    e.events.pagehide();
    e.elements.push({ id: 'b', type: 'text', version: 1, text: 'x'.repeat(512) });
    e.events.pagehide();
    await e.advance(35000, runTimer);
    assert.match(e.badge.textContent, /too large/);
    e.elements.pop();
    e.elements[0].version++;
    e.events.pagehide();
    e.ack(0);
    await e.advance(500);
    await e.advance(1000);
    assert.equal(e.copies.length, 2, 'no immediate duplicate of the smaller revision');
    e.ack(1);
    assert.equal(e.badge.textContent, 'Recovery copy ✓');
  }
});
test('a manual conflict never promises an unconfirmed recovery copy', async () => {
  for (const lang of ['en', 'el']) {
    const e = editor({ lang, limit: 1 });
    let message;
    e.app.api.setToast = (toast) => { message = toast.message; };
    e.draw();
    const original = e.file.getFile;
    e.file.getFile = async function () {
      this.content = '{}';
      return original.call(this);
    };
    await e.manual();
    assert.equal(e.copies.length, 0);
    assert.match(message, /Ctrl\+Shift\+S/);
    assert.doesNotMatch(message, /recovery copy|αντίγραφο ανάκτησης/i);
  }
});
test('oversized scenes block both automatic writes until a smaller edit is confirmed', async () => {
  const e = editor({ limit: 512 });
  e.draw();
  await e.manual();
  e.elements[0].version++;
  e.events.pagehide();
  assert.equal(e.copies.length, 2);
  e.elements.push({ id: 'large', type: 'text', version: 1, text: 'x'.repeat(512) });
  e.events.pagehide();
  e.ack(1);
  await e.advance(31000);
  e.events.pagehide();
  assert.match(e.badge.textContent, /too large.*Ctrl\+S/i);
  assert.equal(e.copies.length, 2, 'oversized data must stay out of the pipe');
  assert.deepEqual(e.writes, [1]);
  e.elements.pop();
  e.events.pagehide();
  assert.equal(e.copies.length, 3);
  await e.advance(3000);
  assert.deepEqual(e.writes, [1]);
  e.ack(2);
  await e.advance(1000);
  assert.deepEqual(e.writes, [1, 1]);
});
test('temporarily viewing an image does not rotate away the previous recovery copy', () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'image', fileId: 'img', version: 1 });
  e.files.img = { dataURL: 'data:image/png;base64,AAAA' };
  e.capture();
  e.elements[0].version++;
  e.capture();
  e.state.viewModeEnabled = true;
  e.capture();
  e.state.viewModeEnabled = false;
  e.capture();
  assert.equal(e.copies.length, 2, 'the last two distinct revisions must remain available');
  e.files.img.dataURL = 'data:image/png;base64,BBBB';
  e.capture();
  assert.equal(e.copies.length, 3);
});
test('a skipped named write cannot change image tokens during its final check', async () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'image', fileId: 'img', version: 1 });
  const original = 'data:image/png;base64,AAAA';
  e.files.img = { dataURL: original };
  e.capture();
  await e.manual();
  e.elements[0].version++;
  e.capture();
  const read = e.file.getFile;
  e.file.getFile = async function () {
    e.files.img.dataURL = 'data:image/png;base64,BBBB';
    return read.call(this);
  };
  await e.advance(2500);
  assert.deepEqual(e.writes, [1]);
  e.files.img.dataURL = original;
  e.file.getFile = read;
  e.capture();
  assert.equal(e.copies.length, 2);
  await e.advance(500);
  assert.deepEqual(e.writes, [1, 1]);
});
test('same-length image replacements refresh recovery with or without a file version', () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'image', fileId: 'img', version: 1 });
  const url = 'data:image/png;base64,';
  e.files.img = { dataURL: url + 'AAAA' };
  e.capture();
  e.files.img.dataURL = url + 'BBBB';
  e.capture();
  e.files.img.version = 2;
  e.capture();
  e.files.img = { ...e.files.img };
  e.capture();
  assert.equal(e.copies.length, 3);
  assert.equal(e.copies[1].files.img.dataURL, url + 'BBBB');
  assert.equal(e.copies[2].files.img.version, 2);
});
test('a matching receipt at expiry cannot authorize a named write before the next timer tick', async () => {
  for (const oversized of [false, true]) {
    const e = editor({ limit: 512 });
    e.draw();
    await e.manual();
    e.elements[0].version++;
    e.events.pagehide();
    if (oversized) {
      e.elements.push({ id: 'large', type: 'text', version: 1, text: 'x'.repeat(512) });
      e.events.pagehide();
    }
    await e.advance(30000, false);
    e.ack(1);
    assert.match(e.badge.textContent, oversized ? /too large/ : /failed/);
    if (oversized) e.elements.pop();
    e.events.visibilitychange();
    await e.advance(499);
    assert.equal(e.copies.length, 2);
    await e.advance(1);
    assert.equal(e.copies.length, 3);
    e.ack(1);
    await e.advance(2100);
    assert.deepEqual(e.writes, [1]);
    e.ack(2);
    await e.advance(500);
    assert.deepEqual(e.writes, [1, 1]);
  }
});
test('large writes show a warning at 30 seconds and accept a delayed receipt without retry', async () => {
  const e = editor();
  e.draw();
  await e.manual();
  e.elements.push({ id: 'a', type: 'image', fileId: 'img', version: 1 });
  e.files.img = { dataURL: 'data:image/png;base64,' + 'A'.repeat(2 * 1024 * 1024) };
  e.events.pagehide();
  await e.advance(30000);
  assert.match(e.badge.textContent, /unconfirmed.*Ctrl\+S/i);
  await e.advance(1500);
  assert.equal(e.copies.length, 2);
  assert.deepEqual(e.writes, [1]);
  e.ack(1);
  await e.advance(1000);
  assert.deepEqual(e.writes, [1, 2]);
  assert.equal(e.copies.length, 2);
});
test('large writes still time out under continuous edits', async () => {
  const e = editor({ lang: 'el' });
  e.elements.push({ id: 'a', type: 'image', fileId: 'img', version: 1 });
  e.files.img = { dataURL: 'data:image/png;base64,' + 'A'.repeat(2 * 1024 * 1024) };
  e.events.pagehide();
  await e.advance(29000);
  e.elements[0].version++;
  e.events.pagehide();
  await e.advance(1000);
  assert.match(e.badge.textContent, /επιβεβαίωση/);
  await e.advance(2000);
  assert.match(e.badge.textContent, /Σφάλμα/);
  await e.advance(500);
  assert.equal(e.copies.length, 3);
  e.ack(2);
  assert.equal(e.badge.textContent, 'Αντίγραφο ανάκτησης ✓');
});
test('a smaller image payload can restore recovery without an element version change', () => {
  const e = editor({ limit: 512 });
  e.elements.push({ id: 'a', type: 'image', fileId: 'img', version: 1 });
  e.files.img = { dataURL: 'data:image/png;base64,' + 'A'.repeat(512) };
  e.capture();
  assert.match(e.badge.textContent, /too large/);
  e.files.img.dataURL = 'data:image/png;base64,AAAA';
  e.capture();
  assert.equal(e.copies.length, 1);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('a browser string limit does not keep retrying the unchanged revision', () => {
  const e = editor();
  vm.runInNewContext(`
    const stringify = JSON.stringify;
    window.attempts = 0;
    JSON.stringify = function (value, ...args) {
      if (value?.type === 'excalidraw' && ++window.attempts === 1)
        throw new RangeError('Invalid string length');
      return stringify(value, ...args);
    };
  `, e.ctx);
  e.draw();
  e.capture();
  assert.equal(e.ctx.attempts, 1);
  assert.match(e.badge.textContent, /too large/);
  e.draw();
  assert.equal(e.ctx.attempts, 2);
  assert.equal(e.copies.length, 1);
});
test('oversized warning supports Greek and leaves manual save available', async () => {
  const e = editor({ lang: 'el', limit: 1 });
  e.state.zenModeEnabled = true;
  e.draw();
  assert.match(e.badge.textContent, /μεγάλο.*Ctrl\+S/i);
  assert.equal(e.badge.hidden, false);
  await e.manual();
  assert.deepEqual(e.writes, [1]);
  assert.equal(e.copies.length, 0);
  e.elements.length = 0;
  e.capture();
  assert.equal(e.badge.hidden, true);
});
test('a recovery failure stays visible in zen mode and clears with the canvas', () => {
  const e = editor();
  e.state.zenModeEnabled = true;
  e.draw();
  assert.equal(e.badge.hidden, true);
  e.draw(false);
  assert.equal(e.badge.hidden, false);
  e.elements.length = 0;
  e.capture();
  assert.equal(e.badge.hidden, true);
});
test('a stale automatic read cannot cancel a newer manual save', async () => {
  for (const stage of ['preflight', 'read-back', 'read-error']) {
    let resumeManual, resumeRead;
    const e = editor({
      afterWrite: (size) => size === 3 ? new Promise((resolve) => { resumeManual = resolve; }) : undefined,
    });
    e.draw();
    await e.manual();
    const original = e.file.getFile;
    let reads = 0;
    e.file.getFile = async function () {
      if (++reads === (stage === 'preflight' ? 1 : 2)) {
        await new Promise((resolve) => { resumeRead = resolve; });
        if (stage === 'read-error') throw Error('stale read');
      }
      return original.call(this);
    };
    e.draw();
    await e.advance(2100);
    assert.equal(typeof resumeRead, 'function');
    e.draw();
    const saving = e.manual();
    assert.equal(typeof resumeManual, 'function');
    resumeRead();
    await flush();
    assert.doesNotMatch(e.badge.textContent, /File changed/, stage);
    resumeManual();
    await saving;
    e.draw();
    await e.advance(2100);
    assert.deepEqual(e.writes, stage === 'preflight' ? [1, 3, 4] : [1, 2, 3, 4], stage);
  }
});
test('canceling Save As keeps a verified automatic write on the original file', async () => {
  for (const stage of ['write', 'read-back']) {
    for (const cancelFirst of [true, false]) {
      let finish, cancel;
      const gate = () => new Promise((resolve) => { finish = resolve; });
      const e = editor({
        afterWrite: (size) => stage === 'write' && size === 2 ? gate() : undefined,
        saveAs: () => new Promise((resolve) => { cancel = () => resolve(false); }),
      });
      e.draw();
      await e.manual();
      const original = e.file.getFile;
      let reads = 0;
      e.file.getFile = async function () {
        if (stage === 'read-back' && ++reads === 2) await gate();
        return original.call(this);
      };
      e.draw();
      await e.advance(2100);
      assert.equal(typeof finish, 'function');
      const dialog = e.app.actionManager.actions.saveFileToDisk.perform(e.elements, e.state);
      if (cancelFirst) {
        cancel();
        await dialog;
      }
      finish();
      await flush();
      if (!cancelFirst) {
        cancel();
        await dialog;
      }
      e.draw();
      await e.advance(2100);
      assert.deepEqual(e.writes, [1, 2, 3], stage);
      assert.equal(e.badge.textContent, 'Autosave ✓');
    }
  }
});
test('canceling Save As cannot hide a failed automatic read or a content conflict', async () => {
  for (const conflict of [true, false]) {
    let cancel, resume, message;
    const e = editor({
      saveAs: () => new Promise((resolve) => { cancel = () => resolve(false); }),
    });
    e.app.api.setToast = (args) => { message = args.message; };
    e.draw();
    await e.manual();
    const original = e.file.getFile;
    let reads = 0;
    e.file.getFile = async function () {
      if (++reads === 2) {
        await new Promise((resolve) => { resume = resolve; });
        if (!conflict) throw Error('cannot read');
        this.content = '{';
      }
      return original.call(this);
    };
    e.draw();
    await e.advance(2100);
    const dialog = e.app.actionManager.actions.saveFileToDisk.perform(e.elements, e.state);
    resume();
    await flush();
    assert.equal(message, undefined);
    cancel();
    await dialog;
    assert.match(message, conflict ? /changed on disk/ : /Autosave stopped/);
    e.draw();
    await e.advance(2100);
    assert.deepEqual(e.writes, [1, 2]);
  }
});
test('a failed read after saving stops named writes without claiming an external edit', async () => {
  for (const manual of [true, false]) {
    const e = editor();
    e.draw();
    if (!manual) {
      await e.manual();
      e.draw();
    }
    let message;
    e.app.api.setToast = (toast) => { message = toast.message; };
    const read = e.file.getFile;
    e.file.getFile = async function () {
      const file = await read.call(this);
      file.text = async () => { throw Error('read interrupted'); };
      return file;
    };
    if (manual) await e.manual();
    else await e.advance(2500);
    assert.match(message, /unavailable|Autosave stopped/);
    assert.doesNotMatch(e.badge.textContent, /File changed/);
    const writes = e.writes.length;
    e.file.getFile = read;
    e.draw();
    await e.advance(2500);
    assert.equal(e.writes.length, writes);
    await e.manual();
    e.draw();
    await e.advance(2500);
    assert.equal(e.writes.length, writes + 2);
  }
});
test('another program writing right after a save is a conflict, not a new baseline', async () => {
  const theirs = (change) => (content) => {
    const doc = JSON.parse(content);
    change(doc);
    return JSON.stringify(doc);
  };
  for (const [manual, edit] of [true, false].flatMap((manual) => [
    [manual, theirs((doc) => { doc.type = 'other'; })],
    [manual, theirs((doc) => { doc.version = 3; })],
    [manual, theirs((doc) => { delete doc.type; })],
    [manual, theirs((doc) => { delete doc.version; })],
    [manual, theirs((doc) => { doc.elements[0].id = 'theirs'; })],
    // The same IDs and versions do not make the content ours.
    [manual, theirs((doc) => { doc.elements[0].width = 99; })],
    [manual, theirs((doc) => { doc.appState.viewBackgroundColor = '#000'; })],
    [manual, () => '{'],
  ])) {
    const e = editor();
    e.draw();
    if (!manual) {
      await e.manual();
      e.draw();
    }
    const original = e.file.getFile;
    let reads = 0, external;
    e.file.getFile = async function () {
      // An automatic save reads metadata once before writing.
      if (++reads === (manual ? 1 : 2)) {
        this.modified++;
        this.content = external = edit(this.content);
      }
      return original.call(this);
    };
    if (manual) await e.manual();
    else await e.advance(2100);
    const count = e.writes.length;
    assert.match(e.badge.textContent, /File changed/);
    e.draw();
    await e.advance(3100);
    assert.equal(e.writes.length, count);
    assert.equal(e.file.content, external);
  }
});
test('a replaced or missing image after a manual or automatic save blocks the next write', async () => {
  for (const manual of [true, false]) {
    for (const change of ['replace', 'remove', 'omit files']) {
      const e = editor();
      e.elements.push({ type: 'image', fileId: 'img', id: 'a', version: 1 });
      e.files.img = { dataURL: 'data:image/png;base64,AAAA' };
      e.capture();
      if (!manual) {
        await e.manual();
        e.draw();
      }
      const original = e.file.getFile;
      let reads = 0, external;
      e.file.getFile = async function () {
        if (++reads === (manual ? 1 : 2)) {
          const doc = JSON.parse(this.content);
          if (change === 'replace') doc.files.img.dataURL = 'data:image/png;base64,BBBB';
          else if (change === 'remove') delete doc.files.img;
          else delete doc.files;
          this.content = external = JSON.stringify(doc);
          this.modified++;
        }
        return original.call(this);
      };
      if (manual) await e.manual();
      else await e.advance(2100);
      assert.match(e.badge.textContent, /File changed/, change);
      e.draw();
      await e.advance(3100);
      assert.equal(e.writes.length, manual ? 1 : 2);
      assert.equal(e.file.content, external);
      assert.equal(e.copies.at(-1).files.img.dataURL, e.files.img.dataURL);
    }
  }
});
test('matching image saves ignore unused files and keep the data from the start of the save', async () => {
  const e = editor();
  e.elements.push({ type: 'image', fileId: 'img', id: 'a', version: 1 });
  e.files.img = { dataURL: 'data:image/png;base64,AAAA' };
  e.files.unused = { dataURL: 'data:image/png;base64,CCCC' };
  const original = e.file.getFile;
  e.file.getFile = async function () {
    const doc = JSON.parse(this.content);
    delete doc.files.unused;
    this.content = JSON.stringify(doc);
    return original.call(this);
  };
  const saving = e.manual();
  e.files.img.dataURL = 'data:image/png;base64,BBBB';
  await saving;
  await e.advance(2100);
  assert.deepEqual(e.writes, [1, 1]);
  assert.equal(JSON.parse(e.file.content).files.img.dataURL, e.files.img.dataURL);
});
test('ordinary edits wait for a receipt and coalesce to the latest revision', async () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  e.events.change(e.elements);
  assert.equal(e.copies.length, 0);
  await e.advance(550);
  assert.equal(e.copies.length, 1);
  for (let i = 0; i < 10; i++) {
    e.elements[0].version++;
    e.events.change(e.elements);
    await e.advance(550);
  }
  assert.equal(e.copies.length, 1);
  e.ack(0);
  await e.advance(500);
  assert.equal(e.copies.length, 2);
  assert.equal(e.copies[1].elements[0].version, 11);
  e.elements[0].version++;
  e.events.pagehide();
  assert.equal(e.copies.length, 3, 'closing must still flush the latest edit');
  e.ack(2);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
test('continuous edits do not postpone a missing receipt warning', async () => {
  const e = editor();
  e.elements.push({ id: 'a', type: 'rectangle', version: 1 });
  for (let i = 0; i < 6; i++) {
    e.elements[0].version++;
    e.events.pagehide();
    await e.advance(5000);
  }
  assert.equal(e.copies.length, 6);
  assert.match(e.badge.textContent, /failed/);
  e.ack(5);
  assert.match(e.badge.textContent, /failed/);
  await e.advance(1000);
  assert.equal(e.copies.length, 7);
  e.ack(6);
  assert.equal(e.badge.textContent, 'Recovery copy ✓');
});
