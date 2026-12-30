'use strict';

const { spawn } = require('node:child_process');
const { setTimeout: pause } = require('node:timers/promises');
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
// Stop only a browser process started here. Closing its pipes lets Node exit
// even if a descendant process keeps them open.
async function stop(browser, wait = 5000) {
  const running = () => Number.isInteger(browser.pid) && browser.exitCode === null && browser.signalCode === null;
  const exited = async () => {
    const limit = Date.now() + wait;
    while (running() && Date.now() < limit) await pause(50);
    return !running();
  };
  let clean = await exited();
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    if (!running()) break;
    clean = false;
    browser.kill(signal);
    await exited();
  }
  for (const stream of browser.stdio) stream?.destroy();
  return clean;
}
module.exports = { appId, manifestId, start, stop };
