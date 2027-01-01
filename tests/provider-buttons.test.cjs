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

test('page visibility, fixed bindings, rename and icon overrides stay independent', async t => {
  const { listQuickReplies, resolveQr, qrLabel, renameQrRefs } = await import('../src/quick-replies.js');
  const { createFeature } = await import('../src/settings.js');
  const { normalizeRadialConfig } = await import('../src/radial-config.js');
  const qr = { id: 7, label: '原名', dom: { isConnected: true } };
  const set = { name: 'A', qrList: [qr] };
  const calls = [];
  globalThis.quickReplyApi = { listSets: () => [set.name], getSetByName: n => n === set.name ? set : null,
    executeQuickReply: (...args) => calls.push(args) };
  const config = { toolbarButtons: [[]], radial: normalizeRadialConfig({}) };
  globalThis.window = { SillyTavern: { getContext: () => ({ extensionSettings: { 'ST-Chat-Jumper': config } }) } };
  t.after(() => { delete globalThis.quickReplyApi; delete globalThis.window; });
  const [action] = listQuickReplies(null);
  const cell = config.radial.menus[0].items[0];
  Object.assign(cell, { action: { type: 'qr', id: action.id }, label: '原名', qrCustomLabel: false });
  const settings = createFeature({ state: {}, dependencies: {} });
  settings.saveButtonSettings([{ id: 'qr:' + action.id, enabled: true, iconId: 'tb:chevronUp' }]);
  config.selections = [{ rows: [{ items: [{ ...cell.action, children: [{ ...cell.action }] }] }] }];
  qr.dom.isConnected = false;
  qr.label = '新名';
  assert.equal(listQuickReplies(null).length, 0);
  assert.equal(listQuickReplies('A').length, 1);
  assert.equal(qrLabel(cell), '新名');
  resolveQr(action.id).execute();
  set.name = 'B';
  assert.ok(renameQrRefs(config, 'A', 'B'));
  const stored = settings.getButtonSettings().find(b => b.id.startsWith('qr:'));
  assert.equal(stored.iconId, 'tb:chevronUp');
  assert.equal(stored.id, 'qr:' + cell.action.id);
  const selected = config.selections[0].rows[0].items[0];
  assert.equal(selected.id, cell.action.id);
  assert.equal(selected.children[0].id, cell.action.id);
  resolveQr(cell.action.id).execute();
  assert.deepEqual(calls, [['A', 7], ['B', 7]]);
  cell.qrCustomLabel = true;
  assert.equal(qrLabel(normalizeRadialConfig(config.radial).menus[0].items[0]), '原名');
});

test('picked floor controls resolve on the requested row and never substitute a stale or ambiguous target', async t => {
  const { createFeature } = await import('../src/action-registry.js');
  const { providerRef } = await import('../src/provider-buttons.js');
  const clicks = [];
  class Control {
    classList = ['mes_button', 'demo-action']; dataset = {}; isConnected = true;
    closest(selector) { return selector === '.mes' ? this.row : selector.startsWith(':disabled') ? this.disabled : selector.startsWith('.mes_buttons'); }
    getAttribute() { return null; } matches() { return false; } querySelector() { return null; }
    click() { clicks.push(this.row.id); }
  }
  globalThis.HTMLElement = Control;
  t.after(() => { delete globalThis.HTMLElement; });
  function row(id) {
    const r = { id, querySelectorAll() { return this.buttons; } };
    r.buttons = [Object.assign(new Control(), {row:r})];
    return r;
  }
  const reading = row(1), held = row(2);
  const record = { scope:'floor', key:'class:demo-action', id:'dom:abc', label:'Demo' };
  const pickedButtons = JSON.parse(JSON.stringify([record]));
  const reg = createFeature({ dependencies: { toastInfo() {}, getReadingMessage: () => reading,
    getHostContext: () => ({extensionSettings:{'ST-Chat-Jumper':{pickedButtons}}}), isSelectionCurrent: t => !t.stale } });
  const fire = target => reg.executeShortcutAction(providerRef('external:dom:abc'), target);
  assert.equal(await fire(), true);
  assert.equal(await fire({mesEl:held}), true);
  assert.equal(await fire({mesEl:held, stale:true}), false);
  held.buttons[0].disabled = true;
  assert.equal(await fire({mesEl:held}), false);
  held.buttons.push(Object.assign(new Control(), {row:held}));
  assert.equal(await fire({mesEl:held}), false);
  pickedButtons.push(record);
  assert.equal(await fire(), false);
  assert.deepEqual(clicks, [1,2]);
});
