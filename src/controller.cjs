'use strict';
const { randomUUID } = require('node:crypto');
const Recovery = require('./recovery.cjs');
const page = '(' + require('./page.cjs').toString() + ')';

const pipe = require('./pipe.cjs');

function connect(browser, root, notify, lang) {
  const pages = new Set(),
    sessions = new Map(),
    documents = new Map();
  const call = pipe(browser, event, notify);
  async function attach(info) {
    if (
      info.type !== 'page' ||
      !info.url.startsWith('https://excalidraw.com/') ||
      pages.has(info.targetId)
    )
      return;
    pages.add(info.targetId);
    try {
      const { sessionId } = await call('Target.attachToTarget', {
        targetId: info.targetId,
        flatten: true,
      });
      sessions.set(sessionId, info.targetId);
      await call('Runtime.enable', {}, sessionId);
    } catch (e) {
      pages.delete(info.targetId);
      throw e;
    }
  }
  async function event({ method, params: p, sessionId: sid }) {
    if (method === 'Target.targetCreated' || method === 'Target.targetInfoChanged')
      return attach(p.targetInfo);
    if (method === 'Target.detachedFromTarget') {
      pages.delete(sessions.get(p.sessionId));
      sessions.delete(p.sessionId);
      documents.delete(p.sessionId);
      return;
    }
    if (!sessions.has(sid)) return;
    if (method === 'Runtime.executionContextsCleared') documents.delete(sid);
    if (
      method === 'Runtime.executionContextDestroyed' &&
      documents.get(sid)?.contextId === p.executionContextId
    )
      documents.delete(sid);
    if (method === 'Runtime.executionContextCreated') {
      const c = p.context;
      if (
        c.origin !== 'https://excalidraw.com' ||
        !c.auxData?.isDefault ||
        c.auxData.frameId !== sessions.get(sid)
      )
        return;
      const key = '__localRecovery_' + randomUUID().replaceAll('-', '');
      const name = key + '_send';
      const contextId = c.id;
      const doc = { key, name, contextId, recovery: new Recovery(root, lang) };
      documents.set(sid, doc);
      await call('Runtime.addBinding', { name, executionContextId: contextId }, sid);
      const expression =
        page +
        '(' +
        JSON.stringify(key) +
        ',' +
        JSON.stringify(name) +
        ',' +
        JSON.stringify(lang) +
        ',(' + Recovery.hasImageData.toString() + '),' + Recovery.maxScene + ')';
      const result = await call(
        'Runtime.evaluate',
        { expression, contextId, returnByValue: true },
        sid,
      );
      if (result.exceptionDetails) notify('unavailable');
      if (!result.result?.value && documents.get(sid) === doc) documents.delete(sid);
    }
    if (method === 'Runtime.bindingCalled') {
      const doc = documents.get(sid);
      if (!doc || p.executionContextId !== doc.contextId || p.name !== doc.name) return;
      if (p.payload === 'unavailable' || p.payload === 'named-unavailable') {
        notify(p.payload);
        return;
      }
      const split = p.payload.indexOf('\n');
      const receipt = Number(p.payload.slice(0, split));
      if (split < 1 || !Number.isSafeInteger(receipt) || receipt < 1) return;
      let ok = false;
      try {
        doc.recovery.write(p.payload.slice(split + 1));
        ok = true;
      } catch {
        notify('disk');
      }
      const expression = 'window.' + doc.key + '?.ack?.(' + ok + ',' + receipt + ')';
      await call('Runtime.evaluate', { expression, contextId: doc.contextId }, sid);
    }
  }
  call('Target.setDiscoverTargets', { discover: true, filter: [{ type: 'page' }] }).catch(
    (error) => {
      // Chrome closes the second process when forwarding a file to a running instance.
      if (error.message !== 'closed') notify('connection');
    },
  );
  return { call, sessions, documents };
}
module.exports = connect;
