import { EXT_SETTINGS_KEY } from './constants.js';
import { discoverButtons, invokeButton, pickButton, validIdentity } from './button-discovery.js';

function saved(ctx) {
  const records = ctx?.extensionSettings?.[EXT_SETTINGS_KEY]?.pickedButtons;
  if (!Array.isArray(records)) return [];
  const ids = new Map();
  for (const item of records) {
    if (typeof item?.id !== 'string' || !/^dom:[a-z0-9-]{1,90}$/i.test(item.id)) continue;
    ids.set(item.id, ids.has(item.id) ? null : item);
  }
  return [...ids.values()].filter(item => item && validIdentity(item) && typeof item.label === 'string');
}

// The colon keeps these local external actions distinct from the public dotted id namespace.
export function pickedActions(ctx, getReadingMessage, toastInfo) {
  return saved(ctx).map(item => ({
    type: 'external', id: item.id, label: item.label, icon: item.icon,
    floorTarget: item.scope === 'floor',
    execute: ({ selectionInfo } = {}) => invokeButton(item, item.scope === 'floor' ? selectionInfo?.mesEl ?? getReadingMessage() : null, toastInfo),
  }));
}

export function mountButtonDiscovery(page, getHostContext, getReadingMessage, refresh) {
  const panel = document.createElement('details');
  panel.className = 'stcj-config-card stcj-discovery';
  panel.innerHTML = `<summary>第三方按钮 · 发现与拾取</summary>
    <p class="stcj-settings-note">加入后，可在悬浮条的添加区或轮盘的「第三方按钮」中选用。楼层按钮跟随选区、长按或当前阅读楼层。仅添加可信插件。</p>
    <div class="stcj-editor-tools"><button type="button">重新扫描</button><button type="button">从页面拾取</button></div>
    <input class="text_pole" type="search" aria-label="搜索插件按钮" placeholder="搜索插件按钮">
    <div role="status"></div><div class="stcj-discovery-list"></div>`;
  page.append(panel);
  const [scan, pick] = panel.querySelectorAll('button');
  const query = panel.querySelector('input');
  const status = panel.querySelector('[role="status"]');
  const list = panel.lastElementChild;
  const same = (a, b) => a.scope === b.scope && a.key === b.key;
  let found = [];
  function render() {
    list.replaceChildren();
    const entries = saved(getHostContext());
    for (const item of [...entries, ...found.filter(f => !entries.some(e => same(e, f)))]) {
      if (!item.label.toLowerCase().includes(query.value.trim().toLowerCase())) continue;
      const row = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = item.label;
      name.title = item.key;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.id ? '移除' : '加入';
      button.onclick = () => change(item);
      row.append(name, button);
      list.append(row);
    }
    if (!list.childElementCount) list.textContent = '暂无匹配按钮。可试试从页面拾取。';
  }
  function change(item) {
    const ctx = getHostContext();
    const entries = saved(ctx);
    if (item.id) {
      if (!window.confirm(`移除「${item.label}」？悬浮条和轮盘中已绑定的引用将失效。`)) return;
    } else if (entries.some(e => same(e, item))) {
      status.textContent = '此按钮已加入。';
      return;
    }
    const settings = ctx.extensionSettings[EXT_SETTINGS_KEY] ??= {};
    settings.pickedButtons = item.id ? entries.filter(e => e.id !== item.id)
      : [...entries, { ...item, id: 'dom:' + (ctx.uuidv4?.() ?? crypto.randomUUID()) }];
    ctx.saveSettingsDebounced();
    refresh();
    status.textContent = item.id ? '已移除绑定。' : `已加入「${item.label}」，请在添加区或轮盘中选用。`;
    render();
  }
  scan.onclick = () => {
    status.textContent = '';
    found = discoverButtons(getReadingMessage());
    render();
  };
  panel.ontoggle = () => { if (panel.open) scan.click(); };
  query.oninput = render;
  let disposePick;
  pick.onclick = () => {
    disposePick = pickButton(panel.closest('dialog'), item => {
      if (!item) { status.textContent = '无法唯一识别这个控件，请选择插件入口或楼层工具栏按钮。'; return; }
      query.value = '';
      change(item);
    });
  };
  return {
    stopPicking: () => disposePick?.(),
    remove(id) {
      const item = saved(getHostContext()).find(entry => entry.id === id);
      if (item) change(item);
    },
  };
}
