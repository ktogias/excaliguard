'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { setImmediate: flush } = require('node:timers/promises');
const install = require('../src/page.cjs');

// Simulate the editor and advance time explicitly. No network or browser required.
function editor({ origin = 'https://excalidraw.com', standalone = true, lang = 'en' } = {}) {
  let now = 10000,
    tick;
  const badge = { style: {}, isConnected: true };
  const events = {},
    writes = [],
    copies = [],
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
      return { lastModified: this.modified, size: 10 };
    },
  };
  const save = {
    async perform(list, s) {
      writes.push(list.length);
      file.modified++;
      return { appState: { fileHandle: file } };
    },
  };
  const app = {
    props: { isCollaborating: false },
    actionManager: {
      actions: { saveToActiveFile: save, saveFileToDisk: { perform: save.perform } },
    },
    api: {
      getSceneElements: () => elements,
      getSceneElementsIncludingDeleted: () => elements,
      getAppState: () => state,
      getFiles: () => files,
      onChange: () => () => {},
    },
  };
  const root = { __reactFiber$fixture: { stateNode: app } };
  const doc = {
    hidden: false,
    querySelector: () => root,
    createElement: () => badge,
    body: { append() {} },
    addEventListener() {},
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
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
    addEventListener(name, fn) {
      events[name] = fn;
    },
    send(data) {
      copies.push(JSON.parse(data));
    },
  };
  ctx.top = ctx.self = ctx.window = ctx;
  const enabled = vm.runInNewContext(
    '(' + install.toString() + ')("control","send",' + JSON.stringify(lang) + ')',
    ctx,
  );
  return {
    state,
    app,
    enabled,
    copies,
    writes,
    file,
    elements,
    files,
    badge,
    events,
    capture(ok = true) {
      const count = copies.length;
      events.pagehide();
      if (copies.length > count) ctx.control.ack(ok);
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
    async advance(ms) {
      now += ms;
      tick();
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
test('only images referenced by the live scene enter the recovery copy', () => {
  const e = editor();
  e.files.image = { dataURL: 'data:image/png;base64,AA==' };
  e.files.unused = { dataURL: 'data:image/png;base64,AA==' };
  e.elements.push({ id: 'i', type: 'image', fileId: 'image', version: 1 });
  e.capture();
  assert.deepEqual(e.copies[0].files, { image: e.files.image });
});
