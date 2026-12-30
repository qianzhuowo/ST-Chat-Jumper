import { EXT_SETTINGS_KEY } from './constants.js';

function actionFor(api, name, qr) {
  const number = qr.id;
  const id = JSON.stringify([name, number]);
  if (!Number.isSafeInteger(number) || id.length > 1024) return null;
  const title = qr.label || qr.title || '未命名';
  return { type: 'qr', id, title, label: `QR · ${name} / ${title} #${number}`,
    icon: qr.icon || 'fa-comment', execute: () => api.executeQuickReply(name, number) };
}

// Active sets determine the page picker, never whether an explicit binding is callable.
export function resolveQr(id) {
  const api = globalThis.quickReplyApi;
  if (!api?.getSetByName || !api.executeQuickReply) return null;
  let key;
  try { key = JSON.parse(id); } catch { return null; }
  if (!Array.isArray(key) || key.length !== 2 || typeof key[0] !== 'string') return null;
  const [name, number] = key;
  const set = api.getSetByName(name);
  const qr = set?.qrList?.find(q => q.id === number);
  return qr && !set.isDeleted ? actionFor(api, name, qr) : null;
}

export function listQuickReplies(scope = undefined) {
  const api = globalThis.quickReplyApi;
  if (!api?.listSets || !api.getSetByName || !api.executeQuickReply) return [];
  const result = [];
  for (const name of typeof scope === 'string' ? [scope] : api.listSets()) {
    const set = api.getSetByName(name);
    if (!set || set.isDeleted) continue;
    for (const qr of set.qrList ?? []) {
      if (qr.isHidden || (scope === null && !qr.dom?.isConnected)) continue;
      const action = actionFor(api, name, qr);
      if (action) result.push(action);
    }
  }
  return result;
}

export function qrLabel(item) {
  if (item.action?.type !== 'qr') return item.label;
  const qr = resolveQr(item.action.id);
  if (!qr) return '失效 · ' + item.label;
  return item.qrCustomLabel || (!item.label.startsWith('QR · ') && item.qrCustomLabel === undefined) ? item.label : qr.title;
}

export function qrPicker(parent, onPick, selected = '', popup = false) {
  const panel = document.createElement(popup ? 'div' : 'details');
  panel.className = 'stcj-qr-picker';
  panel.innerHTML = `<summary></summary><select class="text_pole" aria-label="快速回复集"></select>
    <input type="search" class="text_pole" placeholder="搜索快速回复" aria-label="搜索快速回复">
    <div class="stcj-bars-palette"></div>`;
  const [summary, select, search, list] = panel.children;
  summary.textContent = selected ? resolveQr(selected)?.label || '快捷回复已失效，重新选择' : '＋ 添加快捷回复 (QR)';
  if (popup) summary.remove();
  function render() {
    list.replaceChildren();
    const scope = select.selectedIndex > 0 ? select.value : null;
    const query = search.value.trim().toLowerCase();
    for (const action of listQuickReplies(scope)) {
      if (!action.label.toLowerCase().includes(query)) continue;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'stcj-mini-btn';
      button.textContent = action.label; button.disabled = selected === action.id;
      button.onclick = () => {
        const current = resolveQr(action.id);
        if (!current) return render();
        if (!popup) panel.open = false;
        onPick(current);
      };
      list.append(button);
    }
    if (!list.childElementCount) list.textContent = '没有匹配的按钮，请切换快速回复集或更改搜索词。';
  }
  panel.ontoggle = event => {
    if (popup ? event.newState !== 'open' : !panel.open) return;
    select.replaceChildren(new Option('当前页面', ''));
    for (const name of globalThis.quickReplyApi?.listSets?.() || []) select.add(new Option(name, name));
    search.value = '';
    render();
  };
  select.onchange = search.oninput = render;
  parent.append(panel);
  return panel;
}

// Neither host persists a set UUID. Only an observed rename of the same set object is reliable.
export function renameQrRefs(config, before, after) {
  let changed = false;
  function rename(id) {
    let key;
    try { key = JSON.parse(id); } catch { return id; }
    if (!Array.isArray(key) || key[0] !== before || !Number.isSafeInteger(key[1])) return id;
    changed = true;
    return JSON.stringify([after, key[1]]);
  }
  for (const bar of [config.buttons, ...(config.toolbarButtons || [])]) {
    for (const button of bar || []) if (button.id?.startsWith('qr:')) button.id = 'qr:' + rename(button.id.slice(3));
  }
  for (const group of [config.radial, ...(config.radial?.schemes || []), ...(config.actions || [])]) {
    for (const menu of group?.menus || []) for (const item of menu.items || []) {
      if (item.action?.type === 'qr') item.action.id = rename(item.action.id);
    }
  }
  return changed;
}

export function watchQuickReplies(services) {
  const names = new WeakMap();
  let previous, timer;
  function refresh() {
    const api = globalThis.quickReplyApi;
    if (!api?.listSets || !api.getSetByName) return;
    const ctx = window.SillyTavern.getContext();
    for (const name of api.listSets()) {
      const set = api.getSetByName(name);
      if (!set) continue;
      const before = names.get(set);
      names.set(set, name);
      if (before === undefined || before === name) continue;
      const config = ctx.extensionSettings?.[EXT_SETTINGS_KEY];
      if (config && renameQrRefs(config, before, name)) ctx.saveSettingsDebounced();
      services.loadSchemeLibrary().then(library => {
        if (renameQrRefs(library, before, name)) return services.saveSchemeLibrary(library);
      }).catch(error => console.warn('[STCJ] QR scheme rename', error));
    }
    const signature = JSON.stringify(listQuickReplies().map(a => [a.label, a.icon]));
    if (signature !== previous) {
      previous = signature;
      services.refreshButtonLayout();
    }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 180); }
  const ctx = window.SillyTavern.getContext();
  for (const type of ['APP_READY', 'CHAT_CHANGED', 'SETTINGS_UPDATED']) {
    if (ctx.eventTypes?.[type]) ctx.eventSource.on(ctx.eventTypes[type], schedule);
  }
  for (const type of ['change', 'input', 'click']) document.addEventListener(type, event => {
    if (event.target.closest?.('[id^="qr--"], [class*="qr--"], .popup')) schedule();
  }, true);
  document.addEventListener('close', schedule, true);
  window.addEventListener('focus', schedule);
  refresh();
}
