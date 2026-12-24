'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const { EventEmitter } = require('node:events');
const { setImmediate: tick } = require('node:timers/promises');
const connect = require('../src/controller.cjs');

function stub() {
  const browser = new EventEmitter();
  const out = new PassThrough(),
    incoming = new PassThrough();
  browser.stdio = [null, null, null, out, incoming];
  const sent = [],
    warnings = [];
  out.on('data', (data) => sent.push(JSON.parse(data.toString().slice(0, -1))));
  const { documents } = connect(browser, null, (warning) => warnings.push(warning), 'en');
  const reply = async (packet) => {
    incoming.write(JSON.stringify(packet) + '\0');
    await tick();
  };
  return { sent, warnings, documents, reply, incoming };
}
test('normal browser handoff closes cleanly, discovery failures notify', async () => {
  const a = stub();
  a.incoming.end();
  await tick();
  assert.deepEqual(a.warnings, []);
  const b = stub();
  await b.reply({ id: b.sent[0].id, error: { message: 'unavailable' } });
  assert.deepEqual(b.warnings, ['connection']);
  b.incoming.end();
});
test('only attach to the official site and skip iframes or isolated worlds', async () => {
  const { sent, reply, documents, incoming } = stub();
  await reply({ id: 1, result: {} });
  async function target(url, type = 'page') {
    await reply({
      method: 'Target.targetCreated',
      params: { targetInfo: { type, targetId: 'main', url } },
    });
  }
  await target('https://excalidraw.com.example.org/');
  await target('https://example.org/');
  await target('https://excalidraw.com/', 'service_worker');
  assert.equal(sent.length, 1);
  await target('https://excalidraw.com/');
  assert.equal(sent[1].method, 'Target.attachToTarget');
  await reply({ id: 2, result: { sessionId: 's' } });
  await reply({ id: 3, result: {} });
  for (const [origin, frameId, isDefault] of [
    ['https://example.org', 'main', true],
    ['https://excalidraw.com', 'child', true],
    ['https://excalidraw.com', 'main', false],
  ]) {
    await reply({
      method: 'Runtime.executionContextCreated',
      sessionId: 's',
      params: {
        context: { origin, id: 4, auxData: { isDefault, frameId } },
      },
    });
  }
  assert.equal(documents.size, 0);
  assert.equal(sent.length, 3);
  incoming.end();
});
