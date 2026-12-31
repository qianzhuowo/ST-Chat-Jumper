const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');

test.before(() => ready);

function fixture(raw, displayText, selectedText, start = displayText.lastIndexOf(selectedText)) {
  const message = { mes: raw, swipes: ['其他？！', raw], swipe_id: 1 };
  const mesEl = { isConnected: true, getAttribute: () => '0' }, container = { textContent: displayText };
  const selection = {
    mesEl, mesId: 0, selectionCtx: { displayText, selectedText, start, end: start + selectedText.length },
    source: { chatId: 'a', message, text: raw, swipe: 1, container },
  };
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
  const ref = api.listShortcutActions().find(a => a.label === '将？！或者！？改为？');
  assert.equal(ref.type, 'script');
  const tone = (target = selection) => api.executeShortcutAction(api.listShortcutActions().find(a => a.label === '防夸张'), target);
  return { ctx, ref, message, calls, tone, run: () => api.executeShortcutAction(ref, selection), empty: () => api.executeShortcutAction(ref) };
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

test('browser line breaks and formatting do not shift the selection into hidden markup', async () => {
  const f = fixture('第一段？！\n**第二段？！**<span title="！？">后面！？</span>', '第一段？！第二段？！后面！？', '第二段？！后面！？');
  assert.equal(await f.run(), true);
  assert.equal(f.message.mes, '第一段？！\n**第二段？**<span title="！？">后面？</span>');
  assert.equal(f.message.swipes[1], f.message.mes);
});

test('a rewritten prefix leaves unique anchors usable; display-only punctuation aborts the whole change', async () => {
  const f = fixture('[raw]你还好吗？！', '前缀你还好吗？！', '？！');
  f.message.extra = { display_text:'前缀你还好吗？！' };
  assert.equal(await f.run(), true);
  assert.equal(f.message.mes, '[raw]你还好吗？');
  assert.equal(f.message.extra.display_text, '前缀你还好吗？');
  const missing = fixture('真的？！没有', '真的？！没有！？', '真的？！没有！？');
  assert.equal(await missing.run(), false);
  assert.deepEqual(missing.calls, []);
  assert.equal(missing.message.mes, '真的？！没有');
});
