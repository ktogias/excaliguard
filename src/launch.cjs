'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const connect = require('./controller.cjs');
const Recovery = require('./recovery.cjs');
const { appId, start } = require('./app.cjs');
const { lang, chrome, root } = require('./config.json');
const profile = path.resolve(__dirname, '..', 'chrome');

const messages =
  lang === 'el'
    ? {
        unavailable: 'Δεν βρέθηκε ο επεξεργαστής. Χρησιμοποίησε Ctrl+S για αποθήκευση.',
        'named-unavailable':
          'Χρησιμοποίησε Ctrl+S για το κύριο αρχείο. Η ανάκτηση παραμένει ενεργή.',
        disk: 'Αποτυχία εγγραφής αντιγράφου ανάκτησης. Αποθήκευσε με Ctrl+S.',
        connection: 'Η ανάκτηση δεν συνδέθηκε. Αποθήκευσε με Ctrl+S.',
        space:
          'Τα αντίγραφα ανάκτησης ξεπερνούν τα 2 GiB. Έλεγξε και διάγραψε όσους παλιούς φακέλους δεν χρειάζεσαι.',
        launch: 'Δεν ήταν δυνατή η εκκίνηση της εφαρμογής.',
      }
    : {
        unavailable: 'Editor unavailable. Use Ctrl+S to save manually.',
        'named-unavailable': 'Use Ctrl+S for the main file. Recovery remains active.',
        disk: 'Could not write a recovery copy. Save manually with Ctrl+S.',
        connection: 'Recovery disconnected. Save manually with Ctrl+S.',
        space: 'Recovery copies exceed 2 GiB. Review and delete old folders you no longer need.',
        launch: 'Could not start the application.',
      };
const warnings = new Set();
function notify(code) {
  if (warnings.has(code)) return;
  warnings.add(code);
  console.error(messages[code]);
  const proc = spawn('notify-send', ['ExcaliGuard', messages[code]], { stdio: 'ignore' });
  proc.on('error', () => {});
}

// Pass only local drawing files. A desktop URL must never become a Chrome flag.
function isDrawing(value) {
  try {
    const file = value.startsWith('file:') ? fileURLToPath(value) : value;
    return path.isAbsolute(file) && /\.excalidraw$/i.test(file);
  } catch {
    return false;
  }
}
const browser = start(chrome, profile, [
  '--app-id=' + appId,
  ...process.argv.slice(2).filter(isDrawing),
]);
browser.on('error', () => notify('launch'));
browser.on('exit', (code) => {
  if (code) notify('launch');
});
connect(browser, root, notify, lang);
// Never delete drawings automatically. Only report when old copies add up.
Recovery.usage(root).then(
  (bytes) => {
    if (bytes > 2 * 1024 ** 3) notify('space');
  },
  () => {},
);
