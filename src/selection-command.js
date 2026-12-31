const command = 'stcj-replace-selection';
const registered = new WeakSet();
const pending = new WeakMap();

// Bind one use to this STscript execution, never to the last global selection.
function register(ctx) {
  const parser = ctx.SlashCommandParser;
  if (registered.has(parser)) return;
  if (!parser?.addCommandObject || parser.commands?.[command]) throw new Error('选区命令不可用或名称冲突');
  parser.addCommandObject(ctx.SlashCommand.fromProps({
    name: command,
    helpString: '仅限 ST Chat Jumper 按钮：在选区内替换标点。示例：/stcj-replace-selection ？！ ！？ ？',
    unnamedArgumentList: [ctx.SlashCommandArgument.fromProps({
      description: '待替换的标点组合，最后一项为替换结果', typeList: [ctx.ARGUMENT_TYPE.STRING], isRequired: true,
    })],
    callback: async ({ _abortController }, value) => {
      const apply = pending.get(_abortController);
      if (!apply) throw new Error('请通过 ST Chat Jumper 按钮选中文字后执行');
      pending.delete(_abortController);
      const parts = String(value).trim().split(/\s+/);
      if (parts.length < 2 || parts.length > 10 || parts.some(part => !/^[？！。，、；：…!?.,;:]{1,8}$/.test(part))) {
        throw new Error('仅允许以空格分隔的标点组合，最后一项为替换结果');
      }
      const replacement = parts.pop();
      const literals = parts.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      await apply(new RegExp(literals.join('|'), 'g'), () => replacement);
      return '';
    },
  }));
  registered.add(parser);
}

export async function runSelectionCommand(ctx, script, { selectionInfo, replaceSelection } = {}) {
  if (!selectionInfo || selectionInfo.selectionCtx === null || !replaceSelection) throw new Error('请先选中楼层正文，再从悬浮条或轮盘执行');
  if (!/^\/stcj-replace-selection\s+[？！。，、；：…!?.,;:\s]+$/.test(script)) throw new Error('选区替换命令须单独执行，仅支持标点');
  register(ctx);
  const abortController = new AbortController();
  pending.set(abortController, (patterns, replacement) => replaceSelection(selectionInfo, patterns, replacement));
  try {
    return await ctx.executeSlashCommandsWithOptions(script, { handleParserErrors: false, abortController });
  } finally {
    pending.delete(abortController);
  }
}
