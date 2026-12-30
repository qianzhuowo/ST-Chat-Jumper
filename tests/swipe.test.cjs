const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');
test.before(() => ready);

function fixture(to) {
  const ctx = { chatId: 'a', chat: [{ mes: 'reply', swipes: ['reply'], swipe_id: 0 }], swipe: { to, state: () => 'none' } };
  let clicks = 0;
  const arrow = { isConnected: true, matches: () => false, closest: () => null, click: () => clicks++ };
  const chat = { querySelector: selector => selector === ':scope > .mes.last_mes[mesid="0"]' ? { querySelector: () => arrow } : null };
  const services = createHarness({
    window: { SillyTavern: { getContext: () => ctx } },
    document: { getElementById: () => chat }, log() {}, toastInfo() {}, toastWarn() {},
  });
  return { ctx, flip: services.quickFlipLatestMessagePage, clicks: () => clicks, arrow };
}

test('swipe is awaited once, with host overswipe and left navigation unchanged', async () => {
  const calls = [];
  const f = fixture(async (...args) => { calls.push(args); });
  assert.deepEqual(await Promise.all([f.flip(), f.flip()]), [true, false]);
  assert.equal(await f.flip('left'), true);
  assert.deepEqual(calls, [[null, 'right', {}], [null, 'left', {}]]);
  assert.equal(f.clicks(), 0);
});

test('busy, failed and stale swipes never cause a second dispatch', async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; throw Error('host failed'); });
  f.ctx.swipe.state = () => 'swiping';
  assert.equal(await f.flip(), false);
  f.ctx.swipe.state = () => 'none';
  f.ctx.isGenerating = true;
  assert.equal(await f.flip(), false);
  f.ctx.isGenerating = false;
  assert.equal(await f.flip(), false);
  assert.equal(calls, 1);
  f.ctx.swipe.to = async () => { f.ctx.chatId = 'b'; };
  assert.equal(await f.flip(), false);
  assert.equal(f.clicks(), 0);
});

test('only a missing API permits a single live right arrow click', async () => {
  const f = fixture();
  assert.deepEqual(await Promise.all([f.flip(), f.flip()]), [true, false]);
  f.arrow.isConnected = false;
  assert.equal(await f.flip(), false);
  assert.equal(await f.flip('left'), false);
  assert.equal(f.clicks(), 1);
});
