const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

class NodeStub {
  children = [];
  dataset = {};
  constructor(tag) { this.tag = tag; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
  classList = { add() {} };
  closest() { return null; }
  remove() { this.replaceChildren(); }
  showModal() { this.open = true; }
  close(value) { this.returnValue = value; this.open = false; this.onclose(); }
  addEventListener(type, fn) { this['on' + type] = fn; }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap(child => child.all(tag))]; }
  click(text) { return this.all('button').find(node => node.textContent === text).onclick(); }
}

async function fixture(t) {
  const { listScriptButtons, mountScriptButtons } = await import('../src/script-buttons.js');
  const body = new NodeStub('body');
  global.document = { body, createElement: tag => new NodeStub(tag) };
  const item = { id: randomUUID(), label: 'test', language: 'javascript', script: 'ctx.runs++' };
  const library = { scriptExampleInitialized: true, toneDownInitialized: true, scriptButtons: [item] };
  const ctx = { extensionSettings: { 'ST-Chat-Jumper': library }, uuidv4: randomUUID,
    saves: 0, runs: 0, saveSettingsDebounced() { this.saves++; } };
  global.SillyTavern = { getContext: () => ctx };
  t.after(() => { delete global.document; delete global.SillyTavern; });
  mountScriptButtons(body, () => {});
  const run = listScriptButtons()[0].execute;
  return { body, ctx, item, library, run, dialog: () => body.all('dialog').find(d => d.open) };
}

test('approval is optional, scoped to exact code and invalidated during a pending run', async t => {
  const { ctx, item, run, dialog } = await fixture(t);
  item.trusted = true; // A legacy flag alone must not authorize code.
  const approve = async choice => {
    const pending = run();
    assert.equal(dialog().all('textarea')[0].value, item.script);
    dialog().click(choice);
    await pending;
  };
  await approve('取消');
  assert.equal(ctx.runs, 0);
  await approve('仅运行一次');
  assert.deepEqual([ctx.runs, ctx.saves], [1, 0]);
  await approve('信任并运行');
  await run();
  assert.deepEqual([ctx.runs, ctx.saves], [3, 1]);
  item.script = 'ctx.runs += 10';
  const pending = run();
  item.script += ';';
  dialog().click('仅运行一次');
  await assert.rejects(pending, /脚本已变化/);
  assert.equal(ctx.runs, 3);
});

test('preview skips invalid rows, honors selection and never imports trust or runs code', async t => {
  const { body, ctx, item, library, run, dialog } = await fixture(t);
  const pending = run();
  dialog().click('信任并运行');
  await pending;
  const preview = async () => {
    await body.click('导入 JSON');
    body.all('textarea').at(-1).value = JSON.stringify([item, null, { ...item, id: randomUUID() }]);
    await body.click('预览导入');
  };
  await preview();
  await body.click('取消');
  assert.deepEqual([ctx.saves, library.scriptButtons.length], [1, 1]);
  await preview();
  const checks = body.all('input');
  assert.equal(checks[1].disabled, true);
  checks[2].checked = checks[0].checked = false;
  checks[0].onchange();
  assert.equal(body.all('button').find(b => b.textContent === '确认导入').disabled, true);
  checks[0].checked = true;
  checks[0].onchange();
  await body.click('确认导入');
  assert.deepEqual([ctx.saves, ctx.runs, library.scriptButtons.length], [2, 1, 2]);
  const [original, copy] = library.scriptButtons;
  assert.notEqual(original.id, copy.id);
  assert.equal(original.trusted, true);
  assert.equal(copy.trusted, undefined);
  assert.equal(copy.trustedCode, undefined);
});
