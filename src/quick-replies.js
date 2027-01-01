import { selectionRefs } from './selection-layout.js';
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
  for (const item of selectionRefs(config.selections)) {
    if (item.type === 'qr') item.id = rename(item.id);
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
  let previous, timer, chatChanged = false;
  function refresh() {
    const api = globalThis.quickReplyApi;
    const ctx = window.SillyTavern.getContext();
    for (const name of api?.listSets?.() ?? []) {
      const set = api.getSetByName?.(name);
      if (!set) continue;
      const before = names.get(set);
      names.set(set, name);
      if (before === undefined || before === name) continue;
      const config = ctx.extensionSettings?.[EXT_SETTINGS_KEY];
      services.updateSelectionRefs(data => renameQrRefs(data, before, name));
      if (config && renameQrRefs(config, before, name)) ctx.saveSettingsDebounced();
      services.loadSchemeLibrary().then(library => {
        if (renameQrRefs(library, before, name)) return services.saveSchemeLibrary(library);
      }).catch(error => console.warn('[STCJ] QR scheme rename', error));
    }
    const signature = JSON.stringify(listQuickReplies().map(a => [a.label, a.icon]));
    if (signature !== previous || chatChanged) {
      previous = signature;
      chatChanged = false;
      services.refreshActionProviders();
    }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 180); }
  const ctx = window.SillyTavern.getContext();
  for (const type of ['APP_READY', 'CHAT_CHANGED', 'SETTINGS_UPDATED']) {
    if (ctx.eventTypes?.[type]) ctx.eventSource.on(ctx.eventTypes[type], () => {
      if (type === 'CHAT_CHANGED') chatChanged = true;
      schedule();
    });
  }
  for (const type of ['change', 'input', 'click']) document.addEventListener(type, event => {
    if (event.target.closest?.('[id^="qr--"], [class*="qr--"], .popup')) schedule();
  }, true);
  document.addEventListener('close', schedule, true);
  window.addEventListener('focus', schedule);
  refresh();
}
