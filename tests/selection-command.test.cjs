const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');

test.before(() => ready);

function fixture(raw, displayText, selectedText, start = displayText.lastIndexOf(selectedText), extra) {
  const message = { mes: raw, swipes: ['其他？！', raw], swipe_id: 1, extra };
  const mesEl = { isConnected: true, getAttribute: () => '0' }, container = { textContent: displayText };
  const calls = [];
  const ctx = {
    chat: [message], chatId: 'a', extensionSettings: {}, ARGUMENT_TYPE: { STRING: 'string' },
    SlashCommand: { fromProps: props => props }, SlashCommandArgument: { fromProps: props => props },
    SlashCommandParser: { addCommandObject(command) { ctx.command = command; } },
    executeSlashCommandsWithOptions(script, { abortController }) {
      const [name, ...args] = script.slice(1).split(' ');
      assert.equal(name, this.command.name);
      this.args = { _abortController: abortController };
      this.beforeCommand?.();
      return this.command.callback(this.args, args.join(' '));
    },
    eventTypes: { MESSAGE_EDITED: 'edited', MESSAGE_UPDATED: 'updated' },
    eventSource: { async emit(type, id) { await Promise.resolve(); calls.push([type, id]); } },
    updateMessageBlock: id => calls.push(id), saveChat: () => calls.push('saved'),
  };
  globalThis.SillyTavern = { getContext: () => ctx };
  const api = createHarness({
    window: { SillyTavern }, document: { querySelector: () => null },
    getReadingMessage: () => mesEl, getMessageElement: () => mesEl, getMessageTextContainer: () => container, toastInfo() {},
  });
  const selection = api.captureFloorTarget(mesEl, { displayText, selectedText, start, end: start + selectedText.length }, null, container);
  const replace = show => {
    api.showHostDialog = show;
    return api.executeShortcutAction({ type: 'plugin', id: 'replaceSelection' }, selection);
  };
  const ref = api.listShortcutActions().find(a => a.label === '将？！或者！？改为？');
  assert.equal(ref.type, 'script');
  const tone = (target = selection) => api.executeShortcutAction(api.listShortcutActions().find(a => a.label === '防夸张'), target);
  const edit = (id, target = selection) => api.executeShortcutAction({ type: 'plugin', id }, target);
  return { api, selection, edit, ctx, ref, message, calls, tone, replace, run: () => api.executeShortcutAction(ref, selection), empty: () => api.executeShortcutAction(ref) };
}

test('防夸张 processes the reading floor once even with legacy settings and a held row', async () => {
  const text = '呀！！！！是？！啥！？好！唉……！等——！!!';
  const f = fixture(text, text, '好！');
  f.ctx.extensionSettings['ST-Chat-Jumper'] = { scriptExampleInitialized: true, scriptButtons: [] };
  f.ctx.chat.push({ mes: '其他！' });
  assert.equal(await f.tone({ mesId: 1, selectionCtx: null }), true);
  assert.deepEqual(f.message.swipes, ['其他？！', '呀！是？啥？好。唉……等——!!']);
  assert.equal(f.ctx.chat[1].mes, '其他！');
  assert.deepEqual(f.calls, [['edited', 0], 0, ['updated', 0], 'saved']);
});

test('防夸张 without a selection changes visible body only', async () => {
  const f = fixture('<span title="！">好！</span>', '好！', '好');
  assert.equal(await f.tone(null), true);
  assert.equal(f.message.mes, '<span title="！">好。</span>');
});

test('防夸张 respects selection boundaries and refuses stale selections', async () => {
  const f = fixture('？！**好！！**呀！', '？！好！！呀！', '！好！！');
  assert.equal(await f.tone(), true);
  assert.equal(f.message.mes, '？。**好！**呀！');
  assert.equal(await f.tone(), false);
  assert.equal(f.message.mes, '？。**好！**呀！');
  assert.equal(await f.tone(null), false); // displayed text no longer matches the source
});

test('only changes the selected repeated occurrence; mixed punctuation, Markdown and other swipes survive', async () => {
  const phrase = '真的吗？！好！？！？!?！', visible = `！${phrase}中${phrase}？`;
  const f = fixture(`！${phrase}中**${phrase}**？`, visible, phrase);
  assert.equal(await f.run(), true);
  assert.equal(f.message.mes, `！${phrase}中**真的吗？好？？!?！**？`);
  assert.deepEqual(f.message.swipes, ['其他？！', f.message.mes]);
  assert.deepEqual(f.calls, [['edited', 0], 0, ['updated', 0], 'saved']);
  await assert.rejects(f.ctx.command.callback(f.ctx.args, '？！ ？'));
});

test('does not join a pair across either boundary and skips unchanged selections', async () => {
  const f = fixture('？！中！？', '？！中！？', '！中！');
  assert.equal(await f.run(), true);
  assert.deepEqual(f.calls, []);
});

test('rejects missing, ambiguous or stale selections, including changes after dispatch', async () => {
  const f = fixture('重复？！重复？！', '重复？！', '？！');
  assert.equal(await f.empty(), false);
  assert.equal(await f.run(), false);
  assert.deepEqual(f.calls, []);
  for (const mutate of [x => x.ctx.chatId = 'b', x => x.message.mes = '更新', x => x.message.swipe_id = 0,
    x => x.ctx.chat[0] = { ...x.message }]) {
    const stale = fixture('正文？！', '正文？！', '？！');
    stale.ctx.beforeCommand = () => mutate(stale);
    assert.equal(await stale.run(), false);
    assert.deepEqual(stale.calls, []);
    assert.equal(stale.message.swipes[1], '正文？！');
  }
});

test('edited example keeps its identity and accepts only literal punctuation rules', async () => {
  const f = fixture('？！？！', '？！？！', '？！');
  const item = { ...f.ref, script: '/stcj-replace-selection ？！ 。' };
  f.ctx.extensionSettings['ST-Chat-Jumper'] = { scriptButtons: [item] };
  item.script += ' | /echo bad';
  assert.equal(await f.run(), false);
  assert.deepEqual(f.calls, []);
  item.script = '/stcj-replace-selection ？！ 。';
  assert.equal(await f.run(), true);
  assert.equal(f.message.mes, '？！。');
});

test('formatting applies only to the chosen occurrence, preserving whitespace and literal dollar signs', async () => {
  for (const [action, expected] of [['quoteSelection', '“ $& ”'], ['boldSelection', ' **$&** '], ['italicSelection', ' *$&* ']]) {
    const text = '前 $& 中 $& 后';
    const f = fixture(text, text, ' $& ');
    assert.equal(await f.edit(action), true);
    assert.equal(f.message.mes, `前 $& 中${expected}后`);
    assert.deepEqual(f.message.swipes, ['其他？！', f.message.mes]);
    assert.equal(f.calls.at(-1), 'saved');
  }
});

test('deleteSelection confirms, rechecks its snapshot and never invokes floor deletion', async () => {
  for (const outcome of ['cancel', 'stale', 'ok']) {
    const f = fixture('前中后', '前中后', '中');
    let floorDeletes = 0;
    f.api.requestNativeMessageDelete = () => { floorDeletes++; };
    f.api.showHostDialog = () => assert.fail('unexpected dialog');
    assert.equal(await f.edit('deleteSelection'), false);
    assert.equal(f.message.mes, '前中后');
    if (outcome === 'stale') f.message.swipe_id = 0;
    if (outcome !== 'cancel') assert.equal(await f.edit('deleteSelection'), outcome === 'ok');
    assert.equal(floorDeletes, 0);
    assert.equal(f.message.mes, outcome === 'ok' ? '前后' : '前中后');
    if (outcome !== 'ok') assert.deepEqual(f.calls, []);
  }
});

test('text actions refuse absent, ambiguous and recycled floor selections', async () => {
  for (const action of ['quoteSelection', 'boldSelection', 'italicSelection', 'deleteSelection']) {
    const f = fixture('重复重复', '重复', '重复');
    f.api.showHostDialog = async () => true;
    assert.equal(await f.edit(action, null), false);
    assert.equal(await f.edit(action), false);
    assert.deepEqual(f.calls, []);
    const recycled = fixture('原文', '原文', '原文');
    recycled.api.showHostDialog = async () => true;
    recycled.selection.mesEl.getAttribute = () => '1';
    assert.equal(await recycled.edit(action), false);
    assert.deepEqual(recycled.calls, []);
    assert.equal(recycled.message.mes, '原文');
  }
});

test('literal replacement keeps repeated phrases distinct and validates again after the input dialog', async () => {
  const raw = '**hi there** + hi there';
  const make = () => fixture(raw, 'hi there + hi there', 'hi there');
  const f = make();
  assert.equal(await f.replace(async () => '$&'), true);
  assert.equal(f.message.swipes[1], '**hi there** + $&');
  for (const mutate of [x => x.ctx.chatId = 'b', x => x.message.swipe_id = 0, x => x.message.mes = 'changed', x => x.message.extra = { display_text: 'changed' }]) {
    const stale = make();
    assert.equal(await stale.replace(async () => { mutate(stale); return ''; }), false);
    assert.deepEqual(stale.calls, []);
    assert.equal(stale.message.swipes[1], raw);
  }
  const changed = make();
  changed.ctx.eventSource.emit = async () => { changed.message.mes = 'another writer'; };
  assert.equal(await changed.replace(async () => 'ok'), false);
  assert.deepEqual(changed.calls, []);
});

test('browser line breaks and formatting do not shift the selection into hidden markup', async () => {
  const f = fixture('第一段？！\n**第二段？！**<span title="！？">后面！？</span>', '第一段？！第二段？！后面！？', '第二段？！后面！？');
  assert.equal(await f.run(), true);
  assert.equal(f.message.mes, '第一段？！\n**第二段？**<span title="！？">后面？</span>');
  assert.equal(f.message.swipes[1], f.message.mes);
});

test('a rewritten prefix leaves unique anchors usable; display-only punctuation aborts the whole change', async () => {
  const f = fixture('[raw]你还好吗？！', '前缀你还好吗？！', '？！', undefined, { display_text:'前缀你还好吗？！' });
  assert.equal(await f.run(), true);
  assert.equal(f.message.mes, '[raw]你还好吗？');
  assert.equal(f.message.extra.display_text, '前缀你还好吗？');
  const missing = fixture('真的？！没有', '真的？！没有！？', '真的？！没有！？');
  assert.equal(await missing.run(), false);
  assert.deepEqual(missing.calls, []);
  assert.equal(missing.message.mes, '真的？！没有');
});
