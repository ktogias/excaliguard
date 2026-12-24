'use strict';

// Private pipes inherited only by the dedicated Excalidraw process. No network listener.
function pipe(browser, event, notify) {
  const request = browser.stdio[3],
    replies = browser.stdio[4];
  const waiting = new Map();
  let next = 0,
    buf = '',
    ended = false;
  function call(method, params = {}, sessionId, delay = 15000) {
    return new Promise((resolve, reject) => {
      if (ended) return reject(Error('closed'));
      const id = ++next;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(Error('timeout ' + method));
      }, delay);
      waiting.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      request.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  function finish() {
    ended = true;
    for (const complete of waiting.values()) complete({ error: { message: 'closed' } });
    waiting.clear();
  }
  browser.on('error', finish);
  request.on('error', finish);
  replies.on('error', finish);
  replies.on('end', finish);
  replies.setEncoding('utf8');
  replies.on('data', (data) => {
    // Search only the new chunk. Large scenes arrive in many pieces.
    const messages = data.split('\0');
    messages[0] = buf + messages[0];
    buf = messages.pop();
    for (const raw of messages) {
      if (!raw) continue;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        continue;
      }
      if (msg.id) {
        waiting.get(msg.id)?.(msg);
        waiting.delete(msg.id);
      } else {
        event(msg).catch((e) => {
          // Closed pages are routine. A timeout naming a Target method is not.
          if (
            !ended &&
            (e.message.startsWith('timeout ') || !/closed|target|context|session/i.test(e.message))
          )
            notify('connection');
        });
      }
    }
  });
  return call;
}
module.exports = pipe;
