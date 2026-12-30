const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');
test.before(() => ready);

test('manual rendering recovers a hidden LittleWhiteBox source only on a visible row with HTML', async t => {
  const { ctx, rows, calls } = scene(t);
  const { renderMessageBlocks } = await import('../src/render-message.js');
  const chat = document.querySelector('#chat');
  chat.querySelectorAll = () => rows;
  document.querySelector = () => chat;
  globalThis.getComputedStyle = () => ({ display: 'none' });
  t.after(() => { delete globalThis.getComputedStyle; });
  rows.forEach(({ code }, i) => Object.assign(code.parentElement, {
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
    hasAttribute: key => key === 'data-xb-render' && i < 3,
  }));
  rows[1].code.textContent = 'plain text';
  rows[2].getBoundingClientRect = () => ({ width: 300, height: 100, top: 700, bottom: 800, left: 0, right: 300 });
  await renderMessageBlocks(ctx, null, assert.fail);
  assert.deepEqual(calls, [0]);
});

function scene(t) {
  const calls = [], settings = {}, xb = { enabled: true, renderEnabled: true };
  const ctx = { chatId: 'a', chat: Array.from({length: 8}, () => ({})),
    extensionSettings: { 'ST-Chat-Jumper': settings, LittleWhiteBox: xb },
    eventSource: { emit: (type, id) => calls.push([type, id]) } };
  const box = () => ({ top: 0, bottom: 300, left: 0, right: 300, width: 300, height: 300 });
  const rows = ctx.chat.map((_, id) => {
    const pre = { dataset: {}, closest: () => null };
    const code = { textContent: '<html>demo</html>', parentElement: pre, closest: () => row };
    const row = { code, isConnected: true, getAttribute: () => String(id), getBoundingClientRect: box,
      querySelector: () => null, querySelectorAll: () => [code], contains: node => node === code };
    pre.parentNode = row;
    return row;
  });
  Object.assign(globalThis, { innerHeight: 600, innerWidth: 600, requestAnimationFrame: queueMicrotask });
  t.after(() => { delete globalThis.innerWidth; delete globalThis.innerHeight; delete globalThis.requestAnimationFrame; });
  const api = createHarness({ window: { SillyTavern: { getContext: () => ctx },
    renderHtmlInIframe: (_, row) => calls.push(Number(row.getAttribute('mesid'))) },
    document: { querySelector: selector => selector === '#chat' ? { getBoundingClientRect: box } : null },
    getMessageElement: id => rows[id], getReadingMessage: () => rows[3],
    resolveFavoriteTarget: id => ({ mesId: id, message: ctx.chat[id] }), ensureFavoriteResolved: (_, r) => r,
    jumpToMessage: async () => true });
  return { api, settings, xb, ctx, calls, rows };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 165));

test('only the final favorite landing requests visible neighbors, respecting renderer budget and opt-out', async t => {
  const { api, settings, xb, calls, rows } = scene(t);
  xb.maxRenderedMessages = 2;
  await api.jumpToFavoriteItem(1);
  await api.jumpToFavoriteItem(5);
  await settle();
  assert.deepEqual(calls, [5, 6]);
  rows[6].code.textContent = 'ordinary code';
  rows[4].getBoundingClientRect = () => ({top: 800, bottom: 900, width: 300, height: 100, left: 0, right: 300});
  await api.jumpToFavoriteItem(5);
  await settle();
  assert.deepEqual(calls, [5, 6, 5]);
  settings.renderOnNavigation = false;
  await api.jumpToFavoriteItem(2);
  await settle();
  assert.deepEqual(calls, [5, 6, 5]);
});

test('range render stays in bounds, respects helper depth and drops stale or dual-renderer requests', async t => {
  const { api, ctx, calls, xb } = scene(t);
  api.state.range.activeRange = { start: 2, end: 3 };
  const page = () => api.runRangeTransaction(async () => true);
  await page();
  ctx.chat[3].swipe_id = 1;
  await settle();
  assert.deepEqual(calls, []);
  api.window.TavernHelper = {};
  ctx.extensionSettings.tavern_helper = { render: { enabled: true, depth: 5 } };
  await page();
  await settle();
  assert.deepEqual(calls, []);
  xb.renderEnabled = false;
  await page();
  await settle();
  assert.deepEqual(calls, [['TH_REQUEST_RENDER_MESSAGE', 3]]);
});
