'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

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

// Bound one snapshot (UTF-16 code units) before parsing it. Excalidraw limits each image to a few MB.
const maxScene = 256 * 1024 * 1024;

// Controller injects this function's source into the editor. Keep it
// self-contained: it cannot refer to anything in Node's module scope.
// This is not a decoder: the user still needs to inspect recovered images.
function hasImageData(dataURL) {
  if (typeof dataURL !== 'string') return false;
  const comma = dataURL.indexOf(',');
  return comma > 0 && /^data:image\/[a-z0-9.+-]+(?:;[^,]+)?$/i.test(dataURL.slice(0, comma)) &&
    /\S/.test(dataURL.slice(comma + 1));
}

// The browser supplies drawing data only. All paths are generated locally.
class Recovery {
  constructor(root, lang = 'en') {
    this.names =
      lang === 'el'
        ? ['Τελευταίο.excalidraw', 'Προηγούμενο.excalidraw', 'Τελευταίο επιβεβαιωμένο - ']
        : ['Latest.excalidraw', 'Previous.excalidraw', 'Last confirmed - '];
    this.root = root;
    this.directory = null;
  }
  start() {
    fs.mkdirSync(this.root, { mode: 0o700, recursive: true });
    const directory = path.join(this.root, stamp());
    fs.mkdirSync(directory, { mode: 0o700 });
    try {
      flushDirectory(this.root);
    } catch (e) {
      // Retries must not accumulate empty folders. rmdir never removes data.
      try { fs.rmdirSync(directory); } catch { /* Keep the original error. */ }
      throw e;
    }
    // Do not mix the new directory with the previous session's paths and
    // identities if creation or the root directory sync fails.
    this.directory = directory;
    this.latest = path.join(directory, this.names[0]);
    this.previous = path.join(directory, this.names[1]);
    this.ids = null;
    this.lastDigest = null;
    this.lastId = this.prevId = this.unconfirmedId = null;
    this.latestComplete = this.previousComplete = this.unconfirmedComplete = false;
  }
  // Count snapshots and interrupted writes. Temporary and retained hard
  // links can share an inode with Latest after an interruption.
  static async usage(root) {
    let total = 0;
    const seen = new Set();
    const session = /^\d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2} - [a-f0-9]{6}$/;
    const snapshot = /^(?:Latest|Previous|Τελευταίο|Προηγούμενο)\.excalidraw$/;
    const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
    const retained = new RegExp('^(?:Last confirmed|Τελευταίο επιβεβαιωμένο) - ' + uuid + '\\.excalidraw$');
    const temporary = new RegExp('^\\.new-' + uuid + '(?:-old)?$');
    for (const folder of await fs.promises.readdir(root, { withFileTypes: true })) {
      if (!folder.isDirectory() || !session.test(folder.name)) continue;
      const dir = path.join(root, folder.name);
      for (const name of await fs.promises.readdir(dir)) {
        if (!snapshot.test(name) && !retained.test(name) && !temporary.test(name)) continue;
        const s = await fs.promises.lstat(path.join(dir, name), { bigint: true }).catch(() => null);
        if (!s?.isFile()) continue;
        const inodeKey = s.dev + '/' + s.ino;
        if (seen.has(inodeKey)) continue;
        seen.add(inodeKey);
        total += Number(s.size);
      }
    }
    return total;
  }
  write(raw) {
    if (raw.length > maxScene) throw Error('Scene too large');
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
      (e) => e.isDeleted || (e.fileId ? hasImageData(doc.files?.[e.fileId]?.dataURL) : e.type !== 'image'),
    );
    // A fresh folder whose first write failed its final sync holds nothing that
    // was ever confirmed. Retry there instead of opening a folder per attempt.
    const latestNow = this.directory && identity(this.latest);
    if (
      !this.directory ||
      (this.ids !== null && !doc.elements.some((e) => this.ids.has(e.id))) ||
      (latestNow !== this.lastId &&
        (this.lastId !== null || latestNow !== this.unconfirmedId)) ||
      identity(this.previous) !== this.prevId
    )
      this.start();
    // Undo or a lost receipt can resubmit the same bytes. Only skip after
    // checking both file identities and only for a successfully synced copy.
    const digest = createHash('sha256').update(raw).digest('hex');
    if (this.lastId && digest === this.lastDigest) return;
    // Keep the last complete drawing if several partial revisions arrive in a row.
    // A failed first directory sync can still leave the only complete
    // snapshot in Latest. Protect it before replacing it with a partial.
    const priorId = this.lastId ?? this.unconfirmedId;
    const priorComplete = this.lastId ? this.latestComplete : this.unconfirmedComplete;
    const rotate = this.lastId
      ? priorComplete || !this.previousComplete
      : priorId && priorComplete && !complete;
    const tmp = path.join(this.directory, '.new-' + randomUUID());
    const back = tmp + '-old';
    // When Previous is the last complete drawing, keep a separate durable
    // link to the acknowledged partial Latest until its replacement commits.
    const retained = !rotate && this.lastId
      ? path.join(this.directory, this.names[2] + randomUUID() + '.excalidraw')
      : null;
    let linked = false, backupLinked = false, replaced = false, committed = false;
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
        backupLinked = true;
        fs.renameSync(back, this.previous);
        backupLinked = false;
        flushDirectory(this.directory);
      } else if (retained) {
        fs.linkSync(this.latest, retained);
        linked = true;
        flushDirectory(this.directory);
      }
      fs.renameSync(tmp, this.latest);
      replaced = true;
      if (!this.lastId) {
        // Remember the unconfirmed drawing separately from the commit.
        // A retry can reuse this folder. Unrelated content must not replace it.
        this.unconfirmedId = identity(this.latest);
        this.unconfirmedComplete = complete;
        this.ids = ids;
      }
      flushDirectory(this.directory);
      const latestId = identity(this.latest);
      if (!latestId || latestId === 'other') throw Error('Recovery destination changed');
      // Advance the committed identities only after directory sync succeeds.
      // If an earlier mutation succeeded but sync failed, the next write
      // starts a fresh folder rather than rotating uncertain recovery files.
      if (rotate) {
        this.prevId = priorId;
        this.previousComplete = priorComplete;
      }
      this.ids = ids;
      this.latestComplete = complete;
      this.lastId = latestId;
      this.lastDigest = digest;
      this.unconfirmedId = null;
      this.unconfirmedComplete = false;
      committed = true;
    } finally {
      // On a failed final sync, leave the durable link visible for recovery.
      // Cleanup after commitment is best effort; an extra copy is safe.
      if (linked && (!replaced || committed)) {
        try { fs.unlinkSync(retained); } catch { /* Safe extra recovery copy. */ }
      }
      // Successful renames consumed these names. An error cleaning up a
      // failed write must not mask the error that interrupted it.
      if (!replaced) {
        try { fs.unlinkSync(tmp); } catch { /* Best effort. */ }
      }
      if (backupLinked) {
        try { fs.unlinkSync(back); } catch { /* Best effort. */ }
      }
    }
  }
}
Recovery.hasImageData = hasImageData;
Recovery.maxScene = maxScene;
module.exports = Recovery;
