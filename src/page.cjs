module.exports = function install(key, binding, lang, hasImageData, maxScene) {
  'use strict';
  if (
    self !== top ||
    location.origin !== 'https://excalidraw.com' ||
    location.pathname !== '/' ||
    !matchMedia('(display-mode: standalone)').matches ||
    typeof window[binding] !== 'function'
  )
    return false;
  if (window[key]) return true;
  const send = window[binding];
  delete window[binding];
  const control = (window[key] = {});
  const el = lang === 'el';
  let tries = 0,
    sequence = 0;
  // Only the standalone editor has this component. Never inspect other pages.
  function findEditor() {
    const root =
      document.querySelector('.excalidraw-container') ||
      document.querySelector('canvas.interactive');
    if (!root) return null;
    const field = Object.keys(root).find((k) => k.startsWith('__reactFiber$'));
    for (let f = root[field]; f; f = f.return) {
      const app = f.stateNode;
      if (app?.api?.getSceneElements && app.api.getAppState && app.api.getFiles && app.api.onChange)
        return app;
    }
  }
  function boot() {
    const app = findEditor();
    if (!app) {
      if (++tries === 120) send('unavailable');
      setTimeout(boot, tries < 120 ? 250 : 1500);
      return;
    }
    const api = app.api;
    const actions = app.actionManager?.actions;
    const save = actions?.saveToActiveFile?.perform;
    let active = null,
      manual = 0,
      generation = 0,
      busy = false,
      paused = false,
      conflict = false,
      seenContent = false;
    let submitted = '',
      confirmed = '',
      changed = true,
      changedAt = 0;
    let timer,
      pending = 0,
      pendingSince = 0,
      pendingLimit = 0,
      failures = 0,
      retryAt = 0,
      issue = '',
      lastCheck = 0,
      missingSince = 0,
      partial = false;
    const badge = document.createElement('button');
    badge.id = 'excalidraw-local-recovery';
    badge.type = 'button';
    badge.lang = lang;
    badge.setAttribute('aria-live', 'polite');
    badge.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:3;max-width:38vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-radius:12px;padding:4px 10px;font:12px/1.35 system-ui,sans-serif;border:1px solid #8884;background:#f9f9fff2;color:#47475b;box-shadow:0 1px 3px #0001';
    document.body.append(badge);
    function status() {
      const state = api.getAppState();
      badge.hidden =
        (!submitted && !issue && !partial) ||
        !!app.props.isCollaborating ||
        !!state.viewModeEnabled ||
        // A failed recovery stays visible even where the normal status is hidden.
        (!issue && (state.zenModeEnabled || !!document.fullscreenElement || innerWidth < 560));
      function message() {
        if (issue === 'oversized')
          return el ? 'Πολύ μεγάλο σχέδιο · Ctrl+S' : 'Drawing too large · Ctrl+S';
        if (issue === 'delayed')
          return el ? 'Αναμονή για επιβεβαίωση · Ctrl+S' : 'Recovery unconfirmed · Ctrl+S';
        if (issue) return el ? 'Σφάλμα ανάκτησης · Ctrl+S' : 'Recovery failed · Ctrl+S';
        if (partial)
          return el ? 'Λείπει εικόνα · Μερική ανάκτηση' : 'Missing image · Partial recovery';
        if (conflict) return el ? 'Το αρχείο άλλαξε · Ctrl+Shift+S' : 'File changed · Ctrl+Shift+S';
        if (!confirmed || confirmed !== submitted) return el ? 'Αποθήκευση…' : 'Saving…';
        if (!active) return el ? 'Αντίγραφο ανάκτησης ✓' : 'Recovery copy ✓';
        if (paused)
          return el ? 'Ανάκτηση ✓ · Παύση αυτόματης αποθήκευσης' : 'Recovery ✓ · Autosave paused';
        if (busy || active.rev !== confirmed)
          return el ? 'Ανάκτηση ✓ · Αποθήκευση…' : 'Recovery ✓ · Saving…';
        return el ? 'Αυτόματη αποθήκευση ✓' : 'Autosave ✓';
      }
      const text = message();
      if (badge.textContent !== text) badge.textContent = text;
      badge.disabled = !active;
      badge.style.cursor = active ? 'pointer' : 'default';
      badge.style.color = issue || conflict ? '#9d3203' : '#41415b';
      badge.title = el
        ? 'Excalidraw/Ανάκτηση' +
          (active
            ? '\n' +
              active.file.name +
              ' · Κλικ για ' +
              (paused ? 'συνέχεια' : 'παύση') +
              ' αυτόματης αποθήκευσης'
            : '\nCtrl+S για αποθήκευση σε αρχείο')
        : 'Excalidraw/Recovery' +
          (active
            ? '\n' + active.file.name + ' · Click to ' + (paused ? 'resume' : 'pause') + ' autosave'
            : '\nCtrl+S to save to a file');
    }
    badge.onclick = () => {
      if (active) {
        paused = !paused;
        changedAt = Date.now();
        status();
      }
    };
    function local(s) {
      return (
        !api.isDestroyed &&
        !s.isLoading &&
        !s.viewModeEnabled &&
        !app.props.isCollaborating &&
        !s.collaborators?.size &&
        !location.hash.startsWith('#room=') &&
        location.pathname === '/'
      );
    }
    function settings(s) {
      const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled, lockedMultiSelections } = s;
      return { viewBackgroundColor, gridSize, gridStep, gridModeEnabled, lockedMultiSelections };
    }
    // Keep references only for current images. A file can change without
    // changing its ID, length or version. Keep image bytes out of the token.
    let images = new Map(), nextImage = 0;
    function revision(els, s, files = api.getFiles(), { compareOnly = false } = {}) {
      const current = new Map();
      function imageToken(id) {
        if (!id) return 0;
        if (current.has(id)) return current.get(id).token;
        const file = files[id];
        if (!hasImageData(file?.dataURL)) return 0;
        let entry = images.get(id);
        if (!entry || entry.dataURL !== file.dataURL || entry.version !== file.version) {
          // Tokens start at 1. An unknown image cannot match a confirmed
          // revision, and a speculative eligibility check must not register it.
          if (compareOnly) return -1;
          entry = { dataURL: file.dataURL, version: file.version, token: ++nextImage };
        }
        current.set(id, entry);
        return entry.token;
      }
      const rev = JSON.stringify([
        settings(s),
        els.map((e) => [
          e.id,
          e.version,
          e.versionNonce,
          e.fileId,
          imageToken(e.fileId),
        ]),
      ]);
      if (!compareOnly) images = current;
      return rev;
    }
    function notice(message) {
      api.setToast?.({ message, duration: 6000 });
    }
    function disarm() {
      generation++;
      active = null;
      conflict = false;
      paused = false;
    }
    function missingImage(els, files) {
      return els.some((e) => (e.fileId ? !hasImageData(files[e.fileId]?.dataURL) : e.type === 'image'));
    }
    function capture(closing = false) {
      if (api.isDestroyed) return;
      clearTimeout(timer);
      timer = null;
      lastCheck = Date.now();
      changed = false;
      const s = api.getAppState();
      if (active && !manual && s.fileHandle !== active.file) disarm();
      if (!local(s)) {
        disarm();
        // Keep the submitted image tokens across temporary view mode.
        // Losing them would rotate an unchanged drawing into both slots.
        status();
        return;
      }
      const els = api.getSceneElements().filter((e) => !e.isDeleted);
      if (!els.length) {
        images.clear();
        partial = false;
        missingSince = 0;
        submitted = confirmed = '';
        pending = failures = retryAt = 0;
        issue = '';
        // Clearing an observed nonempty scene invalidates an in-flight manual
        // activation too, even while there is no active file.
        if (seenContent || active?.hadContent) disarm();
        seenContent = false;
        status();
        return;
      }
      seenContent = true;
      const source = api.getFiles();
      // Check a suspended timer before deciding whether disk backoff applies.
      if (issue === 'oversized') checkReceipt();
      const rev = revision(els, s, source);
      const missing = missingImage(els, source);
      if (missing) {
        if (!missingSince) missingSince = Date.now();
        changed = true;
        if (!closing && !document.hidden && Date.now() - missingSince < 1800) return;
      } else missingSince = 0;
      if (rev !== submitted || missing !== partial) {
        // A slow writer should not collect a queue of full drawings. Read
        // the latest state on receipt, except when the page may disappear.
        if (pending && !closing) {
          changed = true;
          return;
        }
        // Back off after failed writes, but always try once more on hide or close.
        if (!closing && Date.now() < retryAt) {
          changed = true;
          status();
          return;
        }
        const files = Object.create(null);
        for (const e of els) {
          if (e.fileId && hasImageData(source[e.fileId]?.dataURL)) files[e.fileId] = source[e.fileId];
        }
        partial = missing;
        changedAt = Date.now();
        submitted = rev;
        confirmed = '';
        if (active) active.hadContent = true;
        transmit(els, s, files);
      }
      status();
    }
    function transmit(els, s, files) {
      let raw;
      try {
        raw = JSON.stringify({
          type: 'excalidraw',
          version: 2,
          source: 'https://excalidraw.com',
          elements: els,
          appState: settings(s),
          files,
        });
      } catch (error) {
        // The browser may hit its own string length limit before we can measure it.
        if (!(error instanceof RangeError)) throw error;
      }
      if (raw === undefined || raw.length > maxScene) {
        // Keep submitted so this revision is not retried. An oversized
        // edit changes neither an outstanding deadline nor disk retry delays.
        issue = 'oversized';
        return;
      }
      if (issue === 'oversized') issue = '';
      // Images can finish loading without an element version change. Match receipts to
      // individual transmissions, including a final capture during pagehide.
      // Hide can precede the next timer tick. Carry over only a live deadline.
      const now = Date.now();
      if (!pending || now - pendingSince >= pendingLimit) {
        pendingSince = now;
        pendingLimit = 30000;
        if (issue === 'delayed') issue = '';
      }
      // Warn at 30 s regardless of size. Allow one extra second per full
      // 1,048,576 UTF-16 units for a slow write, bounded by the scene cap.
      pendingLimit = Math.max(pendingLimit, 30000 + 1000 * Math.floor(raw.length / 1048576));
      pending = ++sequence;
      try {
        send(pending + '\n' + raw);
      } catch {
        control.ack(false, pending);
      }
    }
    control.ack = (ok, receipt) => {
      if (!pending || receipt !== pending) return;
      // A throttled page can receive a reply before its overdue timer runs.
      if (Date.now() - pendingSince >= pendingLimit) ok = false;
      pending = 0;
      if (ok) failures = retryAt = 0;
      else retryAt = Date.now() + Math.min(15000, 500 * 2 ** Math.min(failures++, 5));
      // This ends the wait for the earlier write only. It cannot confirm
      // the oversized revision or dismiss the warning for the current scene.
      if (issue !== 'oversized') {
        issue = ok ? '' : 'write';
        if (ok && !partial) confirmed = submitted;
        if (!ok) {
          submitted = '';
          changed = true;
        }
      }
      // A smaller revision may already be queued behind the earlier write.
      if (ok && changed && !timer) capture();
      status();
    };
    function checkReceipt() {
      if (!pending) return;
      const elapsed = Date.now() - pendingSince;
      if (elapsed >= pendingLimit) control.ack(false, pending);
      else if (elapsed >= 30000 && !issue) {
        issue = 'delayed';
        status();
      }
    }
    function schedule(elements) {
      // Observe a clear at event time, even when the next captured scene has
      // already been redrawn. An explicitly saved empty scene can still arm.
      const live = (Array.isArray(elements) ? elements : api.getSceneElements()).some((e) => !e.isDeleted);
      if (!live && (seenContent || active?.hadContent)) disarm();
      seenContent = live;
      changed = true;
      if (!timer) timer = setTimeout(capture, Math.max(100, 550 - (Date.now() - lastCheck)));
    }
    function finish() {
      if (!api.isDestroyed) capture(true);
    }
    function visibility() {
      // Hiding may be followed by eviction; becoming visible is a normal
      // capture and must preserve the missing-image grace period.
      capture(document.hidden);
    }
    const stat = (f) => f.lastModified + '/' + f.size;
    const meta = async (h) => stat(await h.getFile());
    // Compare whole elements. Excalidraw clears only this transient field on export.
    function signature(els, background) {
      return JSON.stringify([background, els.filter((e) => !e.isDeleted)], (key, value) =>
        key === 'lastCommittedPoint' ? undefined : value,
      );
    }
    // Keep immutable data URL references from before the save. The editor can
    // mutate its file entries while the write is pending and omit unused files.
    function expectedSave(els, s, files) {
      const data = new Map();
      for (const { fileId } of els) {
        if (fileId) data.set(fileId, files[fileId]?.dataURL);
      }
      return { scene: signature(els, s.viewBackgroundColor), data };
    }
    // Take the baseline from a file that contains the drawing just saved. Metadata
    // alone could adopt another program's write as our own and overwrite it later.
    async function savedMeta(h, expected) {
      const f = await h.getFile();
      // I/O failures follow the unavailable-file path. Only a file we
      // actually read can give evidence of a conflicting edit.
      const contents = await f.text();
      try {
        const { type, version, elements, appState, files } = JSON.parse(contents);
        if (type !== 'excalidraw' || version !== 2) return null;
        if (signature(elements, appState.viewBackgroundColor) !== expected.scene) return null;
        for (const [id, dataURL] of expected.data) {
          if (files?.[id]?.dataURL !== dataURL) return null;
        }
        return stat(f);
      } catch {
        return null;
      }
    }
    function conflicted() {
      disarm();
      conflict = true;
      notice(
        el
          ? 'Το αρχείο άλλαξε στον δίσκο. Πάτησε Ctrl+Shift+S για αποθήκευση με νέο όνομα.'
          : 'The file changed on disk. Use Ctrl+Shift+S to save under a new name.',
      );
    }
    // A successful explicit save replaces the activation, even for the same
    // handle. A failed or cancelled attempt can leave the old one in use.
    function stopNamed(a, reason) {
      if (a !== active) return;
      if (manual) {
        a.pendingFailure = reason;
        return;
      }
      if (reason === 'conflict') return conflicted();
      disarm();
      notice(
        el
          ? 'Η αυτόματη αποθήκευση στο αρχείο σταμάτησε. Το αντίγραφο ανάκτησης διατηρείται. Πάτησε Ctrl+S.'
          : 'Autosave stopped. Recovery is still active. Press Ctrl+S.',
      );
    }
    // Authorize in-place writes only after the editor itself reports a successful explicit save.
    function observe(action) {
      const original = action.perform;
      action.perform = async function (...args) {
        manual++;
        try {
          const s = api.getAppState(),
            els = api.getSceneElements().filter((e) => !e.isDeleted),
            files = api.getFiles(),
            rev = revision(els, s, files),
            expected = expectedSave(els, s, files);
          // A new explicit save of an empty drawing is allowed to arm it.
          // Invalidate any earlier authorization before beginning this attempt.
          if (!els.length && (seenContent || active?.hadContent)) disarm();
          seenContent = !!els.length;
          const attempt = ++generation;
          const result = await original.apply(this, args);
          const file = result?.appState?.fileHandle;
          if (file && attempt === generation) {
            const same = active?.file === file && paused;
            disarm();
            const activation = generation;
            if (file.kind === 'file' && /\.excalidraw$/i.test(file.name) && local(s)) {
              try {
                const fingerprint = await savedMeta(file, expected);
                if (activation !== generation || !local(api.getAppState())) return result;
                if (!fingerprint) {
                  conflicted();
                  return result;
                }
                active = { file, fingerprint, rev, hadContent: !!els.length };
                paused = same;
              } catch {
                notice(
                  el
                    ? 'Το αρχείο δεν είναι διαθέσιμο. Έλεγξέ το και πάτησε Ctrl+S για νέα προσπάθεια.'
                    : 'File unavailable. Check the file and press Ctrl+S to try again.',
                );
              }
            }
          }
          return result;
        } finally {
          manual--;
          if (!manual && active?.pendingFailure) stopNamed(active, active.pendingFailure);
          schedule();
        }
      };
    }
    try {
      if (save && actions.saveFileToDisk?.perform) {
        observe(actions.saveToActiveFile);
        observe(actions.saveFileToDisk);
      } else send('named-unavailable');
    } catch {
      send('named-unavailable');
    }
    function safeToWrite(a, s) {
      return (
        a === active &&
        s.fileHandle === a.file &&
        local(s) &&
        !paused &&
        !manual &&
        !s.openDialog &&
        !s.errorMessage &&
        !s.newElement &&
        !s.editingTextElement &&
        !s.multiElement &&
        !s.selectedElementsAreBeingDragged &&
        !s.isResizing &&
        !s.isRotating &&
        !s.isCropping &&
        s.cursorButton !== 'down'
      );
    }
    async function saveNamed() {
      const a = active,
        rev = confirmed;
      if (
        !a ||
        busy ||
        partial ||
        issue ||
        pending ||
        !rev ||
        rev !== submitted ||
        a.rev === rev ||
        Date.now() - changedAt < 2000 ||
        !safeToWrite(a, api.getAppState())
      )
        return;
      busy = true;
      // Ctrl+S or Save As can supersede an automatic write during preflight.
      const attempt = generation;
      const current = () => a === active && attempt === generation && !manual;
      try {
        if ((await a.file.queryPermission({ mode: 'readwrite' })) !== 'granted')
          throw Error('permission');
        if (!current()) return;
        const before = await meta(a.file);
        if (!current()) return;
        if (before !== a.fingerprint) return stopNamed(a, 'conflict');
        const s = api.getAppState(),
          els = api.getSceneElements().filter((e) => !e.isDeleted),
          files = api.getFiles();
        if (
          !safeToWrite(a, s) ||
          pending ||
          issue ||
          partial ||
          confirmed !== rev ||
          submitted !== rev ||
          Date.now() - changedAt < 2000 ||
          !els.length ||
          revision(els, s, files, { compareOnly: true }) !== rev ||
          missingImage(els, files)
        )
          return;
        const expected = expectedSave(els, s, files);
        const result = await save.call(
          actions.saveToActiveFile,
          api.getSceneElementsIncludingDeleted(),
          s,
          null,
          app,
        );
        // Once the write was issued, keep its verified baseline for the same
        // activation in case the user cancels a concurrent Save As dialog.
        if (a !== active) return;
        if (result?.appState?.fileHandle !== a.file) throw Error('save');
        const fingerprint = await savedMeta(a.file, expected);
        if (a !== active) return;
        if (!fingerprint) return stopNamed(a, 'conflict');
        a.fingerprint = fingerprint;
        a.rev = rev;
      } catch {
        stopNamed(a, 'unavailable');
      } finally {
        busy = false;
        status();
      }
    }
    function crossTab() {
      disarm();
      schedule();
    }
    function storage(e) {
      if (!e.key || e.key === 'excalidraw' || e.key === 'excalidraw-state') crossTab();
    }
    window.addEventListener('storage', storage);
    window.addEventListener('hashchange', crossTab);
    window.addEventListener('beforeunload', finish);
    window.addEventListener('pagehide', finish);
    document.addEventListener('visibilitychange', visibility);
    const off = api.onChange(schedule);
    const interval = setInterval(() => {
      if (api.isDestroyed || app.unmounted) {
        clearInterval(interval);
        clearTimeout(timer);
        off?.();
        badge.remove();
        window.removeEventListener('hashchange', crossTab);
        window.removeEventListener('storage', storage);
        window.removeEventListener('beforeunload', finish);
        window.removeEventListener('pagehide', finish);
        document.removeEventListener('visibilitychange', visibility);
        tries = 0;
        boot();
        return;
      }
      if (!badge.isConnected) document.body.append(badge);
      checkReceipt();
      if (changed && !timer) capture();
      if (active) void saveNamed();
    }, 500);
    capture();
  }
  boot();
  return true;
};
