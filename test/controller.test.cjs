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
test('split packets are reassembled and attach timeouts are reported', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { sent, reply, incoming, warnings } = stub();
  await reply({ id: 1, result: {} });
  const packet = JSON.stringify({
    method: 'Target.targetCreated',
    params: { targetInfo: { type: 'page', targetId: 'main', url: 'https://excalidraw.com/' } },
  });
  for (const part of [packet.slice(0, 9), packet.slice(9, 40), packet.slice(40) + '\0{"id"', ':99}\0']) {
    incoming.write(part);
    await tick();
  }
  assert.equal(sent.length, 2);
  assert.equal(sent[1].method, 'Target.attachToTarget');
  t.mock.timers.tick(15000);
  await tick();
  assert.deepEqual(warnings, ['connection']);
  incoming.end();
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
test('the writer acknowledges the exact request in its live document and rejects invalid data', async (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'excaliguard-controller-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { sent, reply, documents, incoming, warnings } = stub();
  t.after(() => incoming.end());
  await reply({ id: 1, result: {} });
  await reply({
    method: 'Target.targetCreated',
    params: { targetInfo: { type: 'page', targetId: 'main', url: 'https://excalidraw.com/' } },
  });
  await reply({ id: 2, result: { sessionId: 's' } });
  await reply({ id: 3, result: {} });
  await reply({
    method: 'Runtime.executionContextCreated',
    sessionId: 's',
    params: {
      context: {
        origin: 'https://excalidraw.com',
        id: 4,
        auxData: { isDefault: true, frameId: 'main' },
      },
    },
  });
  await reply({ id: 4, result: {} });
  assert.match(sent.at(-1).params.expression, /,268435456\)$/);
  await reply({ id: 5, result: { result: { value: true } } });
  const doc = documents.get('s');
  doc.recovery.root = root;
  const transmit = (payload, executionContextId = 4) =>
    reply({
      method: 'Runtime.bindingCalled',
      sessionId: 's',
      params: { payload, name: doc.name, executionContextId },
    });
  const raw = JSON.stringify({
    type: 'excalidraw',
    version: 2,
    elements: [{ id: 'a', type: 'line' }],
  });
  await transmit('1\n' + raw, 9);
  await transmit('bad\n' + raw);
  assert.equal(sent.length, 5);
  assert.deepEqual(fs.readdirSync(root), []);
  await transmit('7\n' + raw);
  assert.equal(fs.readFileSync(doc.recovery.latest, 'utf8'), raw);
  assert.match(sent.at(-1).params.expression, /ack\?\.\(true,7\)$/);
  await reply({ id: 6, result: {} });
  await transmit('8\n{}');
  assert.match(sent.at(-1).params.expression, /ack\?\.\(false,8\)$/);
  assert.deepEqual(warnings, ['disk']);
  await reply({ id: 7, result: {} });
  await reply({
    method: 'Runtime.executionContextDestroyed',
    sessionId: 's',
    params: { executionContextId: 4 },
  });
  assert.equal(documents.size, 0);
  await transmit('9\n' + raw);
  assert.equal(sent.length, 7);
});
