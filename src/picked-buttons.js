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
    <input class="text_pole" type="search" aria-label="搜索插件按钮" placeholder="搜索名称、来源或状态">
    <div role="status"></div><div class="stcj-discovery-list"></div>`;
  page.append(panel);
  const [scan, pick] = panel.querySelectorAll('button');
  const query = panel.querySelector('input');
  const status = panel.querySelector('[role="status"]');
  const list = panel.lastElementChild;
  const same = (a, b) => a.scope === b.scope && a.key === b.key;
  const empty = document.createElement('p');
  empty.className = 'stcj-settings-note';
  empty.setAttribute('role', 'status');
  list.after(empty);
  function filter() {
    const text = query.value.trim().toLowerCase();
    let count = 0;
    for (const row of list.children) {
      row.hidden = !row.dataset.search.includes(text) && !row.dataset.status.startsWith(text);
      if (!row.hidden) count++;
    }
    empty.hidden = count > 0;
    empty.textContent = text ? '没有匹配的按钮，试试其他关键词。' : '暂无按钮，可试试从页面拾取。';
  }
  function render() {
    list.replaceChildren();
    for (const { item, source, state } of discoverButtons(getReadingMessage(), saved(getHostContext()))) {
      const row = document.createElement('div');
      const name = document.createElement('span');
      const prefix = source + ' · ';
      name.textContent = item.label.startsWith(prefix) ? item.label.slice(prefix.length) : item.label;
      const meta = document.createElement('span');
      meta.className = 'stcj-discovery-meta';
      const badge = document.createElement('span');
      badge.className = 'stcj-status-pill';
      badge.dataset.state = state === '可用' ? 'available' : 'unavailable';
      badge.textContent = state;
      meta.append(source, badge);
      name.append(meta);
      row.dataset.status = state;
      row.dataset.search = `${item.label} ${source} ${item.id ? '已加入' : ''}`.toLowerCase();
      name.title = item.key;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.id ? '移除' : '加入';
      button.setAttribute('aria-label', `${button.textContent} ${item.label}`);
      if (item.id) button.className = 'stcj-discovery-remove';
      button.onclick = () => change(item);
      row.append(name, button);
      list.append(row);
    }
    filter();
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
    render();
  };
  panel.ontoggle = () => { if (panel.open) scan.click(); };
  query.oninput = filter;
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
