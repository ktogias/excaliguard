'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function flushDirectory(dir) {
  const fd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
function stamp() {
  const now = new Date();
  const iso = new Date(+now - now.getTimezoneOffset() * 60000).toISOString();
  return iso.slice(0, 19).replace('T', ' ').replaceAll(':', '.') + ' - ' + randomUUID().slice(0, 6);
}
function identity(p) {
  try {
    const s = fs.lstatSync(p, { bigint: true });
    return s.isFile() ? s.ino + '/' + s.mtimeNs + '/' + s.size : 'other';
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return null;
  }
}

// The browser supplies drawing data only. All paths are generated locally.
class Recovery {
  constructor(root, lang = 'en') {
    this.names =
      lang === 'el'
        ? ['Τελευταίο.excalidraw', 'Προηγούμενο.excalidraw']
        : ['Latest.excalidraw', 'Previous.excalidraw'];
    this.root = root;
    this.directory = null;
  }
  start() {
    fs.mkdirSync(this.root, { mode: 0o700, recursive: true });
    const directory = path.join(this.root, stamp());
    fs.mkdirSync(directory, { mode: 0o700 });
    flushDirectory(this.root);
    // Do not mix the new directory with the previous session's paths and
    // identities if creation or the root directory sync fails.
    this.directory = directory;
    this.latest = path.join(directory, this.names[0]);
    this.previous = path.join(directory, this.names[1]);
    this.ids = null;
    this.lastId = this.prevId = null;
    this.latestComplete = this.previousComplete = false;
  }
  write(raw) {
    const doc = JSON.parse(raw);
    if (
      doc.type !== 'excalidraw' ||
      doc.version !== 2 ||
      !Array.isArray(doc.elements) ||
      !doc.elements.length ||
      doc.elements.every((e) => e?.isDeleted) ||
      !doc.elements.every((e) => typeof e?.id === 'string' && e.id && typeof e.type === 'string')
    ) {
      throw Error('Invalid scene');
    }
    const ids = new Set(doc.elements.map((e) => e.id));
    const complete = doc.elements.every(
      (e) => e.isDeleted || (e.fileId ? !!doc.files?.[e.fileId]?.dataURL : e.type !== 'image'),
    );
    if (
      !this.directory ||
      (this.ids !== null && !doc.elements.some((e) => this.ids.has(e.id))) ||
      identity(this.latest) !== this.lastId ||
      identity(this.previous) !== this.prevId
    )
      this.start();
    // Keep the last complete drawing if several partial revisions arrive in a row.
    const rotate = this.lastId && (this.latestComplete || !this.previousComplete);
    const tmp = path.join(this.directory, '.new-' + randomUUID());
    const back = tmp + '-old';
    // When Previous is the last complete drawing, keep a separate durable
    // link to the acknowledged partial Latest until its replacement commits.
    const retained = !rotate && this.lastId && path.join(this.directory,
      (this.names[0] === 'Latest.excalidraw' ? 'Last confirmed - ' : 'Τελευταίο επιβεβαιωμένο - ') +
      randomUUID() + '.excalidraw');
    let linked = false, replaced = false, committed = false;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      try {
        fs.writeFileSync(fd, raw);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (rotate) {
        fs.linkSync(this.latest, back);
        fs.renameSync(back, this.previous);
        flushDirectory(this.directory);
      } else if (retained) {
        fs.linkSync(this.latest, retained);
        linked = true;
        flushDirectory(this.directory);
      }
      fs.renameSync(tmp, this.latest);
      replaced = true;
      flushDirectory(this.directory);
      const latestId = identity(this.latest);
      if (!latestId || latestId === 'other') throw Error('Recovery destination changed');
      // Advance the committed identities only after directory sync succeeds.
      // If an earlier mutation succeeded but sync failed, the next write
      // starts a fresh folder rather than rotating uncertain recovery files.
      if (rotate) {
        this.prevId = this.lastId;
        this.previousComplete = this.latestComplete;
      }
      this.ids = ids;
      this.latestComplete = complete;
      this.lastId = latestId;
      committed = true;
    } finally {
      // On a failed final sync, leave the durable link visible for recovery.
      // Cleanup after commitment is best effort; an extra copy is safe.
      if (linked && (!replaced || committed)) {
        try { fs.unlinkSync(retained); } catch { /* Safe extra recovery copy. */ }
      }
      for (const file of [tmp, back]) {
        try {
          fs.unlinkSync(file);
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
        }
      }
    }
  }
}
module.exports = Recovery;
