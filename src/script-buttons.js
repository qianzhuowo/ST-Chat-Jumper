import { EXT_SETTINGS_KEY } from './constants.js';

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
  return { label, icon: `fa-solid ${icon.trim().replace(/^fa-solid /, '')}`, script: item.script };
}

function readButtons() {
  const saved = context()?.extensionSettings?.[EXT_SETTINGS_KEY]?.scriptButtons;
  if (!Array.isArray(saved)) return [];
  const seen = new Set(), buttons = [];
  for (const item of saved) {
    if (typeof item?.id !== 'string' || !UUID.test(item.id) || seen.has(item.id)) continue;
    try {
      buttons.push({ id: item.id, ...fields(item) });
      seen.add(item.id);
    } catch { /* A damaged entry must not prevent registration of other actions. */ }
  }
  return buttons;
}

async function run(id) {
  // A toolbar may still hold an old action after an edit or deletion.
  const button = readButtons().find(item => item.id === id);
  if (!button) throw new Error('脚本按钮已删除');
  const ctx = context();
  if (typeof ctx?.executeSlashCommandsWithOptions !== 'function') throw new Error('宿主不支持执行 STscript');
  return ctx.executeSlashCommandsWithOptions(button.script, { handleParserErrors: false });
}

export function listScriptButtons() {
  return readButtons().map(({ id, label, icon }) => ({
    type: 'script', id, label, icon, execute: async () => run(id),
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
  root.append(element('h3', '', 'STscript 按钮'), element('p', 'stcj-settings-note',
    '保存后可在动作列表中选用。脚本可能发送消息或修改数据，请只运行你信任的脚本。'), body, status);
  container.append(root);

  function button(row, text, handler) {
    const node = element('button', 'stcj-mini-btn', text);
    node.type = 'button';
    node.addEventListener('click', async () => {
      status.textContent = '';
      node.disabled = true;
      try { await handler(); }
      catch (error) { status.textContent = error.message || '操作失败'; }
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
    settings.scriptButtons = buttons;
    ctx.saveSettingsDebounced();
    showList();
    mount.register?.();
  }

  function showList() {
    body.replaceChildren();
    const controls = tools();
    button(controls, '新增按钮', () => edit());
    button(controls, '导入 JSON', () => transfer(false));
    const buttons = readButtons();
    button(controls, '导出 JSON', () => transfer(true)).disabled = !buttons.length;
    for (const item of buttons) {
      const row = element('div', 'stcj-setting-row');
      const name = element('span', 'stcj-setting-copy');
      name.style.overflowWrap = 'anywhere';
      name.append(element('i', item.icon), element('span', '', item.label));
      const actions = element('div', 'stcj-editor-tools');
      button(actions, '运行', () => run(item.id));
      button(actions, '编辑', () => edit(item));
      button(actions, '删除', () => {
        body.replaceChildren(element('p', 'stcj-settings-note', `删除「${item.label}」？已绑定此按钮的快捷动作将失效。`));
        const confirm = tools();
        button(confirm, '确认删除', () => save(readButtons().filter(entry => entry.id !== item.id)));
        button(confirm, '取消', showList);
      });
      row.append(name, actions);
      body.append(row);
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
    body.replaceChildren();
    const label = field('名称', item?.label ?? '');
    label.maxLength = 80;
    const icon = field('图标（例如 fa-bolt）', item?.icon ?? DEFAULT_ICON);
    const script = field('STscript', item?.script ?? '', true);
    script.placeholder = '/echo Hello';
    const controls = tools();
    button(controls, '保存', () => {
      const data = fields({ label: label.value, icon: icon.value, script: script.value });
      const buttons = readButtons();
      if (!item) return save(appendButtons(buttons, [data]));
      const index = buttons.findIndex(entry => entry.id === item.id);
      if (index < 0) throw new Error('脚本按钮已删除');
      buttons[index] = { ...data, id: item.id };
      save(buttons);
    });
    button(controls, '取消', showList);
    label.focus();
  }

  function transfer(exporting) {
    body.replaceChildren();
    const text = field(exporting ? '按钮 JSON（可复制）' : '粘贴按钮 JSON 或选择文件', '', true);
    const controls = tools();
    button(controls, '返回', showList);
    if (exporting) {
      text.readOnly = true;
      text.value = asJson(readButtons());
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
      const incoming = items.map((item, index) => {
        try {
          const data = fields(item);
          if (typeof item.id === 'string' && UUID.test(item.id)) data.id = item.id;
          return data;
        }
        catch (error) { throw new Error(`第 ${index + 1} 项：${error.message}`); }
      });
      status.textContent = '';
      body.replaceChildren(element('p', 'stcj-settings-note',
        `将追加 ${incoming.length} 个按钮，重复编号将重新分配。请核对全部脚本，确认导入不会运行脚本。`));
      const review = field('导入预览', JSON.stringify(incoming, null, 2), true);
      review.readOnly = true;
      const confirm = tools();
      button(confirm, '确认导入', () => save(appendButtons(readButtons(), incoming)));
      button(confirm, '取消', showList);
    }
  }

  showList();
}
