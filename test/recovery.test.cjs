'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Recovery = require('../src/recovery.cjs');

function setup(t, lang) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'autosave-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return new Recovery(path.join(temp, 'copies'), lang);
}
function scene(...ids) {
  return JSON.stringify({
    type: 'excalidraw',
    version: 2,
    elements: ids.map((id) => ({ id, type: 'rectangle' })),
    files: {},
    appState: { viewBackgroundColor: '#fff' },
  });
}
const read = (file) => fs.readFileSync(file, 'utf8');
test('atomic rotation retains the two newest nonempty scenes with private permissions', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  assert.equal(fs.existsSync(r.previous), false);
  r.write(scene('a', 'b'));
  r.write(scene('a', 'b', 'c'));
  assert.equal(read(r.previous), scene('a', 'b'));
  assert.equal(read(r.latest), scene('a', 'b', 'c'));
  assert.equal(fs.statSync(r.directory).mode & 0o077, 0);
  assert.equal(fs.statSync(r.latest).mode & 0o077, 0);
  assert.equal(fs.readdirSync(r.directory).length, 2);
});
test('a duplicate committed payload keeps the previous distinct snapshot', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  r.write(scene('a', 'b'));
  const latest = r.latest;
  const id = fs.statSync(latest).ino;
  r.write(scene('a', 'b'));
  assert.equal(read(r.previous), scene('a'));
  assert.equal(fs.statSync(latest).ino, id);
  fs.writeFileSync(latest, 'external edit');
  r.write(scene('a', 'b'));
  assert.notEqual(r.latest, latest);
  assert.equal(read(latest), 'external edit');
  assert.equal(read(r.latest), scene('a', 'b'));
});
test('empty, deleted or malformed scenes leave the last copy untouched', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  for (const payload of [
    '{',
    '{}',
    scene(),
    scene(''),
    scene('a').replace('"type":"rectangle"', '"type":"rectangle","isDeleted":true'),
  ]) {
    assert.throws(() => r.write(payload));
    assert.equal(read(r.latest), scene('a'));
  }
});
test('changing drawings starts a fresh directory, even with path-like element IDs', (t) => {
  const r = setup(t, 'el');
  r.write(scene('a'));
  const first = r.latest;
  r.write(scene('../../other'));
  assert.notEqual(first, r.latest);
  assert.equal(read(first), scene('a'));
  assert.equal(path.basename(r.latest), 'Τελευταίο.excalidraw');
  assert.equal(path.dirname(path.dirname(r.latest)), r.root);
});
test('externally edited recovery files are left in place', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const edited = r.latest;
  fs.writeFileSync(edited, 'changed elsewhere');
  r.write(scene('a', 'b'));
  assert.equal(read(edited), 'changed elsewhere');
  assert.notEqual(edited, r.latest);
});
test('a failed replacement keeps the complete last drawing', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === r.latest) throw Error('simulated disk failure');
    return rename(from, to);
  });
  assert.throws(() => r.write(scene('a', 'b')), /simulated disk failure/);
  assert.equal(read(r.latest), scene('a'));
  assert.ok(fs.readdirSync(r.directory).every((n) => n.endsWith('.excalidraw')));
});
test('a successful rotation never unlinks names consumed by rename', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const unlink = t.mock.method(fs, 'unlinkSync');
  r.write(scene('a', 'b'));
  assert.equal(unlink.mock.callCount(), 0);
  assert.equal(read(r.latest), scene('a', 'b'));
  assert.equal(read(r.previous), scene('a'));
  assert.equal(fs.readdirSync(r.directory).length, 2);
});
test('failed retained-link cleanup cannot invalidate a committed snapshot', (t) => {
  const r = setup(t);
  const partial = JSON.parse(scene('a'));
  partial.elements.push({ id: 'b', type: 'image', fileId: null });
  r.write(scene('a'));
  r.write(JSON.stringify(partial));
  const unlink = t.mock.method(fs, 'unlinkSync', () => {
    throw Object.assign(Error('cleanup'), { code: 'EIO' });
  });
  r.write(scene('a', 'c'));
  assert.equal(unlink.mock.callCount(), 1);
  const [retained] = unlink.mock.calls[0].arguments;
  assert.match(path.basename(retained), /^Last confirmed - /);
  assert.equal(read(retained), JSON.stringify(partial));
  assert.equal(read(r.latest), scene('a', 'c'));
  assert.equal(read(r.previous), scene('a'));
});
test('cleanup errors preserve the original write failure and last confirmed drawing', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === r.previous) throw Error('failed rotation');
    return rename(from, to);
  });
  const unlink = t.mock.method(fs, 'unlinkSync', () => { throw Error('cleanup'); });
  assert.throws(() => r.write(scene('a', 'b')), /failed rotation/);
  assert.equal(unlink.mock.callCount(), 2);
  assert.equal(read(r.latest), scene('a'));
});
test('consecutive partial snapshots cannot evict the last complete drawing', (t) => {
  const r = setup(t);
  const partial = (id) => {
    const doc = JSON.parse(scene('a', id));
    doc.elements[1] = { id, type: 'image', fileId: 'missing' };
    return JSON.stringify(doc);
  };
  r.write(scene('a'));
  r.write(partial('b'));
  r.write(partial('c'));
  assert.equal(read(r.latest), partial('c'));
  assert.equal(read(r.previous), scene('a'));
  assert.equal(fs.readdirSync(r.directory).length, 2, 'successful replacement removes temporary retained link');
  r.write(scene('a', 'd'));
  assert.equal(read(r.previous), scene('a'));
  r.write(scene('a', 'e'));
  assert.equal(read(r.previous), scene('a', 'd'));
});
test('truthy malformed image payloads cannot evict the last complete drawing', (t) => {
  const r = setup(t);
  const full = scene('a');
  r.write(full);
  const image = (dataURL) => {
    const doc = JSON.parse(full);
    doc.elements.push({ id: 'image', type: 'image', fileId: 'f' });
    doc.files.f = { dataURL };
    return JSON.stringify(doc);
  };
  for (const bad of [42, {}, 'not-a-url', 'data:image/png;base64,', 'data:image/png;base64,  ']) {
    r.write(image(bad));
    assert.equal(read(r.previous), full);
  }
  const usable = image('data:image/svg+xml,%3Csvg%3E');
  r.write(usable);
  assert.equal(read(r.previous), full);
  r.write(image('data:image/png;base64,AA=='));
  assert.equal(read(r.previous), usable);
});
test('pending images without file IDs leave a complete previous copy intact', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  for (const id of ['one', 'two']) {
    const doc = JSON.parse(scene('a'));
    doc.elements.push({ id, type: 'image', fileId: null });
    r.write(JSON.stringify(doc));
  }
  assert.equal(read(r.previous), scene('a'));
});

test('a failed directory sync leaves the last confirmed complete snapshot in an older folder', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const complete = scene('a', 'b');
  r.write(complete);
  const old = r.directory, latest = r.latest, previous = r.previous;
  const partial = (id) => {
    const doc = JSON.parse(scene('a', id));
    doc.elements[1] = { id, type: 'image', fileId: 'missing' };
    return JSON.stringify(doc);
  };
  const sync = fs.fsyncSync;
  let directories = 0;
  t.mock.method(fs, 'fsyncSync', (fd) => {
    if (fs.fstatSync(fd).isDirectory() && ++directories === 2)
      throw Error('simulated final directory sync failure');
    return sync(fd);
  });
  assert.throws(() => r.write(partial('c')), /simulated final directory sync failure/);
  assert.equal(read(previous), complete);
  assert.equal(read(latest), partial('c'));
  // The failed revision was never acknowledged. Do not treat it as a new
  // durable baseline or rotate the old files again: retry in a fresh folder.
  r.write(partial('d'));
  assert.notEqual(r.directory, old);
  assert.equal(read(previous), complete);
  assert.equal(read(latest), partial('c'));
  assert.equal(read(r.latest), partial('d'));
  assert.equal(fs.existsSync(r.previous), false);
});

test('failed new-session root sync cannot mix its directory with prior snapshot paths', (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const directory = r.directory, latest = r.latest, previous = r.previous;
  const open = fs.openSync, sync = fs.fsyncSync;
  const targets = new Map(), synced = [];
  let inject = true;
  t.mock.method(fs, 'openSync', (...args) => {
    const fd = open(...args);
    targets.set(fd, args[0]);
    return fd;
  });
  t.mock.method(fs, 'fsyncSync', (fd) => {
    const target = targets.get(fd);
    if (inject && target === r.root) {
      inject = false;
      throw Error('simulated new-session root directory sync failure');
    }
    synced.push(target);
    return sync(fd);
  });
  assert.throws(() => r.write(scene('unrelated')), /new-session root directory sync failure/);
  assert.equal(r.directory, directory, 'failed creation must not commit new folder identity');
  assert.equal(r.latest, latest);
  assert.equal(r.previous, previous);
  assert.equal(read(latest), scene('a'));
  synced.length = 0;
  r.write(scene('a', 'b'));
  assert.equal(path.dirname(r.latest), r.directory);
  assert.ok(synced.includes(path.dirname(r.latest)), 'sync the destination directory before acknowledging');
  assert.equal(read(previous), scene('a'));
  assert.equal(read(latest), scene('a', 'b'));
  r.write(scene('unrelated'));
  assert.notEqual(r.directory, directory);
  assert.equal(read(latest), scene('a', 'b'));
});

for (const [lang, prefix] of [['en', 'Last confirmed - '], ['el', 'Τελευταίο επιβεβαιωμένο - ']]) {
  test(`failed replacement retains confirmed partial and complete copy (${lang})`, (t) => {
    const r = setup(t, lang);
    const partial = (id) => {
      const doc = JSON.parse(scene('a', id));
      doc.elements[1] = { id, type: 'image', fileId: 'missing' };
      return JSON.stringify(doc);
    };
    r.write(scene('a'));
    r.write(partial('b'));
    const dir = r.directory, latest = r.latest, previous = r.previous;
    const sync = fs.fsyncSync;
    let inject = true;
    t.mock.method(fs, 'fsyncSync', (fd) => {
      if (inject && fs.fstatSync(fd).isDirectory() && read(latest) === partial('c')) {
        inject = false;
        throw Error('failed final sync');
      }
      return sync(fd);
    });
    assert.throws(() => r.write(partial('c')), /failed final sync/);
    const retained = () => fs.readdirSync(dir).filter((n) => n.endsWith('.excalidraw')).map((n) => read(path.join(dir, n)));
    assert.equal(read(previous), scene('a'));
    assert.ok(retained().includes(partial('b')), 'acknowledged partial must remain available');
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith(prefix)), 'retained link uses the selected language');
    r.write(partial('d'));
    assert.notEqual(r.directory, dir);
    assert.ok(retained().includes(partial('b')));
    assert.equal(read(previous), scene('a'));
  });
}
test('persistent directory sync failures do not accumulate recovery folders', (t) => {
  for (const rootFails of [true, false]) {
    const r = setup(t);
    const open = fs.openSync, sync = fs.fsyncSync;
    const targets = new Map();
    let failing = true;
    const mocks = [
      t.mock.method(fs, 'openSync', (...args) => {
        const fd = open(...args);
        targets.set(fd, args[0]);
        return fd;
      }),
      t.mock.method(fs, 'fsyncSync', (fd) => {
        if (failing && fs.fstatSync(fd).isDirectory() && (targets.get(fd) === r.root) === rootFails)
          throw Error('sync unsupported');
        return sync(fd);
      }),
    ];
    for (let i = 0; i < 5; i++) assert.throws(() => r.write(scene('a', String(i))), /sync unsupported/);
    assert.equal(fs.readdirSync(r.root).length, rootFails ? 0 : 1);
    failing = false;
    r.write(scene('a'));
    r.write(scene('a', 'b'));
    assert.equal(fs.readdirSync(r.root).length, 1);
    assert.equal(read(r.previous), scene('a'));
    for (const mock of mocks) mock.mock.restore();
  }
});
test('a partial retry preserves a complete first copy whose final directory sync failed', (t) => {
  const r = setup(t);
  const sync = fs.fsyncSync;
  let directories = 0;
  t.mock.method(fs, 'fsyncSync', (fd) => {
    if (fs.fstatSync(fd).isDirectory() && ++directories === 2) throw Error('final sync');
    return sync(fd);
  });
  const doc = JSON.parse(scene('a'));
  doc.elements.push({ id: 'b', type: 'image', fileId: 'image' });
  const partial = JSON.stringify(doc);
  doc.files.image = { dataURL: 'data:image/png;base64,AAAA' };
  const complete = JSON.stringify(doc);
  assert.throws(() => r.write(complete), /final sync/);
  assert.equal(r.lastId, null);
  const folder = r.directory;
  r.write(partial);
  assert.equal(r.directory, folder);
  assert.equal(read(r.previous), complete);
  assert.equal(read(r.latest), partial);
  r.write(partial);
  assert.equal(read(r.previous), complete);
  assert.equal(r.directory, folder);
  r.write(complete);
  assert.equal(read(r.latest), complete);
  assert.equal(read(r.previous), complete);
});
test('a different drawing preserves an unconfirmed first copy after a failed sync', (t) => {
  const r = setup(t);
  const sync = fs.fsyncSync;
  let directories = 0;
  t.mock.method(fs, 'fsyncSync', (fd) => {
    if (fs.fstatSync(fd).isDirectory() && ++directories === 2) throw Error('final sync');
    return sync(fd);
  });
  assert.throws(() => r.write(scene('a')), /final sync/);
  const first = r.latest;
  r.write(scene('b'));
  assert.notEqual(r.latest, first);
  assert.equal(read(first), scene('a'));
  assert.equal(read(r.latest), scene('b'));
  assert.equal(r.unconfirmedId, null);
});
test('an unconfirmed first copy edited elsewhere is left in place', (t) => {
  const r = setup(t);
  const sync = fs.fsyncSync;
  let directories = 0;
  t.mock.method(fs, 'fsyncSync', (fd) => {
    if (fs.fstatSync(fd).isDirectory() && ++directories === 2) throw Error('final sync');
    return sync(fd);
  });
  assert.throws(() => r.write(scene('a')), /final sync/);
  const first = r.latest;
  fs.writeFileSync(first, 'changed elsewhere');
  r.write(scene('a'));
  assert.notEqual(r.latest, first);
  assert.equal(read(first), 'changed elsewhere');
});
test('usage counts session files without following links', async (t) => {
  const r = setup(t);
  r.write(scene('a'));
  r.write(scene('a', 'b'));
  fs.symlinkSync(r.latest, path.join(r.directory, 'link'));
  fs.symlinkSync(r.directory, path.join(r.root, 'folder link'));
  fs.writeFileSync(path.join(r.root, 'unrelated'), 'x');
  assert.equal(await Recovery.usage(r.root), scene('a').length + scene('a', 'b').length);
});
test('oversized scenes are rejected before parsing', (t) => {
  const r = setup(t);
  assert.throws(() => r.write({ length: 2 ** 28 + 1 }), /too large/);
  assert.equal(fs.existsSync(r.root), false);
});
test('failed first write retries in the same still-empty session', (t) => {
  const r = setup(t);
  const write = fs.writeFileSync;
  let failures = 2;
  t.mock.method(fs, 'writeFileSync', (...args) => {
    if (typeof args[0] === 'number' && failures-- > 0) throw Error('disk error');
    return write(...args);
  });
  assert.throws(() => r.write(scene('a')), /disk error/);
  const original = r.directory;
  assert.throws(() => r.write(scene('a')), /disk error/);
  assert.equal(r.directory, original);
  r.write(scene('a'));
  assert.equal(r.directory, original);
  assert.deepEqual(fs.readdirSync(r.root), [path.basename(original)]);
});
test('usage recognizes only recovery filenames within generated session directories', async (t) => {
  const en = setup(t);
  const el = new Recovery(en.root, 'el');
  en.write(scene('one'));
  el.write(scene('two'));
  const archive = path.join(en.root, 'Archive');
  fs.mkdirSync(archive);
  fs.writeFileSync(path.join(archive, 'Latest.excalidraw'), 'unrelated');
  fs.writeFileSync(path.join(en.directory, 'video.mp4'), 'unrelated');
  fs.writeFileSync(path.join(el.directory, 'personal.excalidraw'), 'unrelated');
  const id = 'a0ddf810-512f-4d90-a1d4-b1c819ca1e29';
  const retained = path.join(el.directory, 'Τελευταίο επιβεβαιωμένο - ' + id + '.excalidraw');
  fs.writeFileSync(retained, 'retained');
  fs.linkSync(en.latest, path.join(en.directory, 'Last confirmed - ' + id + '.excalidraw'));
  fs.symlinkSync(retained, en.previous);
  assert.equal(await Recovery.usage(en.root), scene('one').length + scene('two').length + 8);
});
test('usage includes interrupted writes without double-counting temporary links', async (t) => {
  const r = setup(t);
  r.write(scene('a'));
  const file = path.join(r.directory, '.new-a0ddf810-512f-4d90-a1d4-b1c819ca1e29');
  fs.writeFileSync(file, 'interrupted');
  fs.writeFileSync(path.join(r.directory, '.new-not-a-uuid'), 'ignore');
  fs.linkSync(r.latest, file + '-old');
  assert.equal(await Recovery.usage(r.root), scene('a').length + 11);
  fs.unlinkSync(r.latest);
  assert.equal(await Recovery.usage(r.root), scene('a').length + 11);
  assert.equal(read(file), 'interrupted');
});
