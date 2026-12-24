'use strict';

const { spawn } = require('node:child_process');
const appId = 'dnfpoenibinnbbckgbhendmlljoobcfg';
const manifestId = 'https://excalidraw.com/excalidraw';

function start(chrome, profile, args) {
  return spawn(
    chrome,
    [
      '--user-data-dir=' + profile,
      '--profile-directory=Default',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-pipe',
      ...args,
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
}
module.exports = { appId, manifestId, start };
