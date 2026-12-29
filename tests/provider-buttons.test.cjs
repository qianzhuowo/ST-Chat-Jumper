const test = require('node:test');
const assert = require('node:assert/strict');

test('QR references survive duplicate labels and fail closed after removal', async t => {
  const { createFeature } = await import('../src/action-registry.js');
  const { providerRef } = await import('../src/provider-buttons.js');
  const name = 'demo:"集合"';
  const qrList = [1, 2, 3].map(id => ({ id, label: 'same', isHidden: id === 3 }));
  const calls = [];
  globalThis.quickReplyApi = { listSets: () => [name], getSetByName: () => ({ qrList }), executeQuickReply: (...args) => calls.push(args) };
  t.after(() => { delete globalThis.quickReplyApi; });
  const registry = createFeature({ dependencies: { toastInfo() {} } });
  const qr = registry.listShortcutActions().filter(a => a.type === 'qr');
  assert.equal(qr.length, 2);
  const ref = providerRef('qr:' + qr[1].id);
  assert.equal(await registry.executeShortcutAction(ref), true);
  qrList.splice(1, 1);
  assert.equal(await registry.executeShortcutAction(ref), false);
  assert.deepEqual(calls, [[name, 2]]);
});

test('helper depth excludes hidden floors only when requested', async () => {
  const { withinHelperDepth } = await import('../src/render-message.js');
  const chat = [{}, {}, { is_system: true }, {}];
  assert.equal(withinHelperDepth(chat, 1, { depth: 2 }), false);
  assert.equal(withinHelperDepth(chat, 1, { depth: 2, depth_ignore_hidden: true }), true);
  assert.equal(withinHelperDepth(chat, 2, { depth: 0, depth_ignore_hidden: true }), false);
  assert.equal(withinHelperDepth(chat, 0, { depth: 0 }), true);
});
