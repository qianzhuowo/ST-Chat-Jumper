import { EXT_SETTINGS_KEY } from './constants.js';

import { runSelectionCommand } from './selection-command.js';

const EXAMPLE = {
  id: 'e19de81e-aedd-4a41-bfa6-fec04588200e', label: '将？！或者！？改为？',
  icon: 'fa-solid fa-question', script: '/stcj-replace-selection ？！ ！？ ？',
};
const TONE_DOWN = {
  id: 'a8154d2b-7348-40f9-832a-31d3a1deab61', label: '防夸张',
  icon: 'fa-solid fa-volume-low', script: '/stcj-tone-down',
};
const DEFAULT_ICON = 'fa-solid fa-terminal';
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const MAX_JSON = 2000000;
const mounts = new WeakMap();
const context = () => globalThis.SillyTavern?.getContext?.();

function fields(item) {
  const label = typeof item?.label === 'string' ? item.label.trim() : '';
  if (!label || label.length > 80) throw new Error('名称须为 1–80 个字符');
  const icon = item.icon ?? DEFAULT_ICON;
  if (typeof icon !== 'string' || !/^(?:fa-solid )?fa-[a-z0-9-]{1,64}$/.test(icon.trim())) {
    throw new Error('请填写 Font Awesome 实心图标，例如 fa-terminal');
  }
  if (typeof item.script !== 'string' || !item.script.trim()) throw new Error('脚本不能为空');
  const language = item.language ?? 'stscript';
  if (!['stscript', 'javascript'].includes(language)) throw new Error('未知脚本类型');
  return { label, language, icon: `fa-solid ${icon.trim().replace(/^fa-solid /, '')}`, script: item.script };
}

function readButtons(trusted) {
  const settings = context()?.extensionSettings;
  if (!settings) return [];
  const library = settings[EXT_SETTINGS_KEY];
  const saved = Array.isArray(library?.scriptButtons) ? library.scriptButtons : [];
  const seen = new Set(), buttons = [];
  for (const item of saved) {
    if (typeof item?.id !== 'string' || !UUID.test(item.id) || seen.has(item.id)) continue;
    try {
      buttons.push({ id: item.id, ...fields(item) });
      if (isTrusted(item)) trusted?.set(item.id, item.script);
      seen.add(item.id);
    } catch { /* A damaged entry must not prevent registration of other actions. */ }
  }
  if (!library?.scriptExampleInitialized && !seen.has(EXAMPLE.id)) buttons.push({ ...EXAMPLE });
  if (!library?.toneDownInitialized && !seen.has(TONE_DOWN.id)) buttons.push({ ...TONE_DOWN });
  return buttons;
}

function isTrusted(entry) {
  return entry?.language === 'javascript' && entry.trusted === true && entry.trustedCode === entry.script;
}

function confirmJavaScript(button) {
  return new Promise(resolve => {
    const dialog = element('dialog', 'stcj-script-dialog stcj-script-review');
    const code = element('textarea', '');
    code.readOnly = true;
    code.value = button.script;
    code.setAttribute('aria-label', '待运行的 JavaScript');
    const footer = element('footer', '');
    const cancel = element('button', '', '取消');
    const once = element('button', '', '仅运行一次');
    const allow = element('button', '', '信任并运行');
    cancel.autofocus = true;
    cancel.onclick = () => dialog.close();
    once.onclick = () => dialog.close('once');
    allow.onclick = () => dialog.close('trust');
    footer.append(cancel, once, allow);
    dialog.setAttribute('aria-label', '确认运行 JavaScript');
    dialog.append(element('strong', '', '运行 JavaScript · ' + button.label),
      element('div', 'stcj-script-risk', '高风险 · 没有沙箱。代码可读写聊天、修改设置或向外发送数据。请核对来源和完整代码。'), code,
      element('small', '', '仅运行一次不会保存信任。信任仅限当前设置中此按钮的这段代码，跨聊天、重启有效；修改代码或类型后需重新确认。'), footer);
    dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue); };
    document.body.append(dialog);
    dialog.showModal();
  });
}

function showTrust(badge, trusted) {
  badge.dataset.state = trusted ? 'trusted' : 'pending';
  badge.textContent = trusted ? 'JS · 已信任' : 'JS · 待确认';
}

async function run(id, options) {
  // A toolbar may still hold an old action after an edit or deletion.
  const button = readButtons().find(item => item.id === id);
  if (!button) throw new Error('脚本按钮已删除');
  const ctx = context();
  if (button.language === 'javascript') {
    const current = () => context()?.extensionSettings?.[EXT_SETTINGS_KEY]?.scriptButtons?.find(b => b?.id === id);
    const entry = current();
    if (!entry) throw new Error('脚本已失效');
    if (entry.script !== button.script || entry.language !== 'javascript') throw new Error('脚本编号冲突');
    if (!isTrusted(entry)) {
      const choice = await confirmJavaScript(button);
      if (choice !== 'once' && choice !== 'trust') return;
      if (entry !== current() || entry.script !== button.script || entry.language !== 'javascript') throw new Error('脚本已变化，请重新运行');
      if (choice === 'trust') {
        entry.trusted = true;
        entry.trustedCode = button.script;
        ctx.saveSettingsDebounced();
        const badge = globalThis.document?.getElementById?.('stcj-trust-' + id);
        if (badge) showTrust(badge, true);
      }
    }
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    return new AsyncFunction('ctx', '"use strict";\n' + button.script)(context());
  }
  if (typeof ctx?.executeSlashCommandsWithOptions !== 'function') throw new Error('宿主不支持执行 STscript');
  const script = button.script.trim();
  if (script === TONE_DOWN.script) {
    // Match once: a shortened run must not become a full stop in the same pass.
    return options.replaceSelection(options.selectionInfo, /……！|——！|？！|！？|！+/g, token => {
      if (token.includes('？')) return '？';
      if (token.startsWith('！')) return token.length === 1 ? '。' : '！';
      return token.slice(0, -1);
    });
  }
  if (script.startsWith('/stcj-replace-selection')) return runSelectionCommand(ctx, script, options);
  return ctx.executeSlashCommandsWithOptions(button.script, { handleParserErrors: false });
}

export function listScriptButtons() {
  return readButtons().map(({ id, label, icon, script, language }) => ({
    useReadingFloor: language !== 'javascript' && script.trim() === TONE_DOWN.script,
    requiresSelection: language !== 'javascript' && script.trimStart().startsWith('/stcj-replace-selection'),
    type: 'script', id, label, icon, execute: async options => run(id, options),
  }));
}

function appendButtons(current, incoming) {
  const ids = new Set(current.map(item => item.id));
  return current.concat(incoming.map(item => {
    let id = item.id;
    if (typeof id !== 'string' || !UUID.test(id) || ids.has(id)) {
      id = context()?.uuidv4?.() ?? crypto.randomUUID();
      if (!UUID.test(id) || ids.has(id)) throw new Error('无法创建唯一的按钮编号');
    }
    ids.add(id);
    return { ...item, id };
  }));
}

function asJson(buttons) {
  return JSON.stringify({ version: 1, buttons }, null, 2);
}

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function mountScriptButtons(container, register) {
  const previous = mounts.get(container);
  if (previous?.root.parentNode === container) {
    previous.register = register;
    return;
  }
  const root = element('section', 'stcj-config-card');
  const mount = { root, register };
  mounts.set(container, mount);
  const body = element('div', 'stcj-script-buttons');
  const status = element('p', 'stcj-settings-note');
  status.setAttribute('role', 'status');
  root.append(element('h3', '', '脚本管理'), element('p', 'stcj-settings-note',
    '在悬浮条或轮盘中添加已保存的脚本。仅运行可信代码。'), body, status);
  container.append(root);

  function button(row, text, handler) {
    const node = element('button', 'stcj-mini-btn', text);
    node.type = 'button';
    node.addEventListener('click', async () => {
      const feedback = node.closest('dialog.stcj-script-dialog')?.querySelector('[role="status"]') || status;
      feedback.textContent = '';
      node.disabled = true;
      try { await handler(); }
      catch (error) { feedback.textContent = error.message || '操作失败'; }
      finally { node.disabled = false; }
    });
    row.append(node);
    return node;
  }

  function tools() {
    const row = element('div', 'stcj-editor-tools');
    body.append(row);
    return row;
  }

  function save(buttons) {
    const ctx = context();
    if (!ctx?.extensionSettings || typeof ctx.saveSettingsDebounced !== 'function') throw new Error('宿主设置不可用');
    if (asJson(buttons).length > MAX_JSON) throw new Error('按钮库超过 200 万字符上限');
    const settings = ctx.extensionSettings[EXT_SETTINGS_KEY] ??= {};
    // Only local edits retain trust. fields() strips it from imports and exports.
    const trusted = new Map();
    readButtons(trusted);
    settings.scriptButtons = buttons.map(item => item.language === 'javascript' && trusted.get(item.id) === item.script
      ? { ...item, trusted: true, trustedCode: item.script } : item);
    settings.toneDownInitialized = true;
    settings.scriptExampleInitialized = true; // Persist removal as well as edits.
    ctx.saveSettingsDebounced();
    showList();
    mount.register?.();
  }

  function tool(parent, title, icon, handler) {
    const node = button(parent, '', handler);
    node.title = title;
    node.setAttribute('aria-label', title);
    node.append(element('i', 'fa-solid fa-' + icon));
    return node;
  }

  function showList() {
    const trusted = new Map();
    const buttons = readButtons(trusted);
    body.replaceChildren();
    const controls = tools();
    button(controls, '新增脚本', () => edit()).classList.add('stcj-primary');
    button(controls, '导入 JSON', () => transfer(false));
    button(controls, '导出 JSON', () => transfer(true)).disabled = !buttons.length;
    const list = element('div', 'stcj-script-list');
    body.append(list);
    for (const item of buttons) {
      const row = element('div', 'stcj-script-row');
      const title = button(row, '', () => edit(item));
      const badge = element('span', 'stcj-status-pill', 'STscript');
      if (item.language === 'javascript') {
        badge.id = 'stcj-trust-' + item.id;
        showTrust(badge, trusted.get(item.id) === item.script);
      }
      title.append(element('span', 'stcj-script-label', item.label), badge);
      title.classList.add('stcj-script-name');
      title.title = item.label;
      tool(row, '运行', 'play', () => run(item.id));
      tool(row, '编辑', 'pen', () => edit(item));
      const more = element('div', 'stcj-script-more');
      more.hidden = true;
      const toggle = tool(row, '更多操作', 'ellipsis', () => {
        more.hidden = !more.hidden;
        toggle.setAttribute('aria-expanded', String(!more.hidden));
      });
      button(more, '复制', () => save(appendButtons(readButtons(), [{ ...item, label: item.label.slice(0, 75) + ' 副本' }])));
      button(more, '导出', () => transfer(true, [item]));
      button(more, '删除', () => {
        body.replaceChildren(element('p', 'stcj-settings-note', '删除「' + item.label + '」？已绑定的快捷动作将失效。'));
        const confirm = tools();
        button(confirm, '确认删除', () => save(readButtons().filter(entry => entry.id !== item.id)));
        button(confirm, '取消', showList);
      });
      row.append(more);
      list.append(row);
    }
  }

  function field(title, value, multiline = false) {
    const label = element('label', 'stcj-setting-copy', title);
    const input = element(multiline ? 'textarea' : 'input', multiline ? 'stcj-config-json' : 'text_pole');
    input.value = value;
    input.spellcheck = false;
    if (multiline) input.rows = 7;
    label.append(input);
    body.append(label);
    return input;
  }

  function edit(item) {
    const dialog = element('dialog', 'stcj-script-dialog');
    dialog.innerHTML =       '<header><strong></strong></header>' +
      '<div class="stcj-script-meta"><label>名称<input class="text_pole" maxlength="80" placeholder="脚本名称"></label>' +
      '<label>类型<select class="text_pole"><option value="stscript">STscript</option><option value="javascript">JavaScript</option></select></label></div>' +
      '<header>脚本内容</header><textarea spellcheck="false" aria-label="脚本内容"></textarea><small></small>' +
      '<footer><span role="status"></span></footer>';
    const [header, codeHeader] = dialog.querySelectorAll('header');
    header.firstChild.textContent = item ? '编辑脚本' : '新增脚本';
    const label = dialog.querySelector('input');
    const language = dialog.querySelector('select');
    const script = dialog.querySelector('textarea');
    label.value = item?.label || '';
    script.value = item?.script || '';
    language.value = item?.language || 'stscript';
    language.onchange = () => {
      const js = language.value === 'javascript';
      script.placeholder = js ? 'toastr.info("Hello");' : '/echo Hello';
      dialog.querySelector('small').textContent = js ? '可使用 await 和 ctx（酒馆上下文）。代码具有页面权限，仅运行可信脚本。' : '选区示例：/stcj-replace-selection ？！ ！？ ？';
    };
    language.onchange();
    tool(codeHeader, '放大或还原编辑区', 'expand', () => dialog.classList.toggle('is-wide'));
    const controls = dialog.querySelector('footer');
    button(controls, '取消', () => dialog.close());
    button(controls, '保存', () => {
      const data = fields({ label: label.value, language: language.value, icon: item?.icon, script: script.value });
      const buttons = readButtons();
      if (!item) save(appendButtons(buttons, [data]));
      else {
        const index = buttons.findIndex(entry => entry.id === item.id);
        if (index < 0) throw new Error('脚本按钮已删除');
        buttons[index] = { ...data, id: item.id };
        save(buttons);
      }
      dialog.close();
    });
    dialog.onclose = () => dialog.remove();
    root.append(dialog);
    dialog.showModal();
    label.focus();
  }

  function showImportDiff(items) {
    status.textContent = '';
    const current = readButtons();
    const list = element('div', 'stcj-script-diff');
    const summary = element('strong', '');
    summary.setAttribute('role', 'status');
    body.replaceChildren(summary, element('p', 'stcj-settings-note',
      '仅追加勾选项，不覆盖现有按钮。与本地或前面已选项重复的 ID、缺失或无效的 ID 将重新分配。异常项不可选。导入不运行脚本，也不继承信任。'), list);
    const rows = items.map((item, index) => {
      const row = element('div', 'stcj-script-diff-row');
      const label = element('label', '');
      const check = element('input', '');
      check.type = 'checkbox';
      const name = typeof item?.label === 'string' && item.label.trim() || '未命名';
      const type = item?.language ?? 'stscript';
      const language = type === 'javascript' ? 'JavaScript' : type === 'stscript' ? 'STscript' : '未知类型';
      const badge = element('span', 'stcj-status-pill');
      label.append(check, element('bdi', '', `${index + 1}. ${name}`), element('small', '', language));
      row.append(label, badge);
      list.append(row);
      let data;
      try {
        data = fields(item);
        if (typeof item.id === 'string' && UUID.test(item.id)) data.id = item.id;
        check.checked = true;
        check.onchange = refresh;
      } catch (error) {
        check.disabled = true;
        badge.dataset.state = 'unavailable';
        badge.textContent = '异常 · ' + error.message;
      }
      const details = element('details', '');
      details.append(element('summary', '', '查看代码与 ID'),
        element('code', '', 'ID: ' + (typeof item?.id === 'string' ? item.id : '未提供')),
        element('pre', '', typeof item?.script === 'string' ? item.script : '无有效代码'));
      row.append(details);
      return { check, badge, data };
    });
    const controls = tools();
    button(controls, '取消', showList);
    const confirm = button(controls, '确认导入', () => {
      const buttons = readButtons();
      if (asJson(buttons) !== asJson(current)) throw new Error('按钮库已变化，请取消并重新预览');
      const selected = rows.filter(row => row.data && row.check.checked).map(row => row.data);
      if (selected.length) save(appendButtons(buttons, selected));
    });
    function refresh() {
      const ids = new Set(current.map(item => item.id));
      let count = 0, invalid = 0;
      for (const { data, check, badge } of rows) {
        if (!data) { invalid++; continue; }
        const duplicate = ids.has(data.id);
        badge.dataset.state = !data.id || duplicate ? 'pending' : 'available';
        badge.textContent = !data.id ? '新增 · 分配 ID' : duplicate ? '重复 ID · 另存' : '新增';
        if (check.checked) {
          count++;
          if (data.id) ids.add(data.id);
        }
      }
      summary.textContent = `导入预览 · 已选 ${count}/${rows.length} · 异常 ${invalid}`;
      confirm.disabled = !count;
    }
    refresh();
  }

  function transfer(exporting, entries = readButtons()) {
    body.replaceChildren();
    const text = field(exporting ? '按钮 JSON（可复制）' : '粘贴按钮 JSON 或选择文件', '', true);
    const controls = tools();
    button(controls, '返回', showList);
    if (exporting) {
      text.readOnly = true;
      text.value = asJson(entries);
      const url = URL.createObjectURL(new Blob([text.value], { type: 'application/json' }));
      const link = element('a', '');
      link.href = url;
      link.download = 'stcj-script-buttons.json';
      body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const file = element('input', '');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    controls.append(file);
    button(controls, '选择文件', () => file.click());
    file.addEventListener('change', async () => {
      const selected = file.files[0];
      if (!selected) return;
      file.value = '';
      try {
        if (selected.size > MAX_JSON * 4) throw new Error('文件过大');
        const json = await selected.text();
        if (!body.contains(file)) return;
        text.value = json;
        preview();
      } catch (error) { status.textContent = error.message; }
    });
    button(controls, '预览导入', preview);

    function preview() {
      if (text.value.length > MAX_JSON) throw new Error('文件超过 200 万字符上限');
      const data = JSON.parse(text.value);
      const items = Array.isArray(data) ? data : data?.version === 1 && data.buttons;
      if (!Array.isArray(items) || !items.length) throw new Error('未找到有效的按钮列表');
      if (items.length > 2000) throw new Error('单次最多预览 2000 项，请分批导入');
      showImportDiff(items);
    }
  }

  showList();
}
