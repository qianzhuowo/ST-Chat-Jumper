// Modified 2026-12-23. Panel shortcuts are local UI operations. No chat/selection is passed.
import { createButtonLibrary } from './button-library.js';
import { ICONS } from './constants.js';
export const requiredServices = ['getReadingMessage', 'getHostContext', 'getToolbarCount', 'getButtonSettings', 'saveButtonSettings', 'registerShortcutAction', 'refreshButtonLayout', 'toastInfo'];
const key = Symbol.for('st.chat-jumper.buttons.v1');
const eventName = 'st:chat-jumper:buttons-changed';
export const isPanelId = id => typeof id === 'string' && /^ext-[a-z][a-z0-9_-]{0,47}$/.test(id);

function findEntry(id) {
  const node = document.getElementById(id);
  return node?.isConnected && !node.disabled && node.getAttribute('aria-disabled') !== 'true' ? node : null;
}

export function createFeature({ dependencies }) {
  const panels = new Map();
  const busy = new Set();
  let api, pending = false;
  function refresh() {
    if (!api || pending || window[key] !== api) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      if (api) dependencies.refreshButtonLayout();
    });
  }
  function register({ id, label, icon = 'layers', open } = {}, internal = false) {
    if (!api || !isPanelId(id) || (!internal && id.startsWith('ext-local-')) || panels.size >= 58 || typeof open !== 'function' ||
        typeof label !== 'string' || !label.trim() || label.length > 40 ||
        typeof icon !== 'string' || !Object.hasOwn(ICONS, icon) || typeof ICONS[icon] !== 'string') {
      throw new TypeError('Invalid STCJ panel button');
    }
    const panel = Object.freeze({ id, label: label.trim(), icon, defaultEnabled: false });
    const detach = dependencies.registerShortcutAction({
      ...panel, type: 'plugin', execute: options => openPanelButton(id, options?.row),
    });
    panels.set(id, { panel, open, detach });
    refresh();
    return () => {
      if (panels.get(id)?.panel !== panel) return;
      detach();
      panels.delete(id);
      refresh();
    };
  }
  function listPanelButtons() { return Array.from(panels.values(), e => e.panel); }
  async function openPanelButton(id, row) {
    const entry = panels.get(id);
    if (!entry || busy.has(id)) return false;
    busy.add(id);
    try {
      const { open } = entry;
      if (await (row ? open(row) : open()) !== false) return true;
      dependencies.toastInfo(entry.panel.label + ' 尚未就绪，请检查扩展是否启用。');
    } catch {
      dependencies.toastInfo('无法打开' + entry.panel.label + '，请检查扩展状态。');
    } finally { busy.delete(id); }
    return false;
  }
  let library;
  function mountPanelButtons() {
    if (window[key]) return () => {};
    api = Object.freeze({ version: 1, register: def => register(def), list: listPanelButtons, get: id => panels.get(id)?.panel });
    // Re-resolve the target on every press. Both plugins can mount after STCJ.
    register({ id: 'ext-baibai', label: '柏宝绘', icon: 'palette', open() {
      const target = findEntry('bbi-menu-item') || findEntry('bbi-topbar-button')?.querySelector('.drawer-toggle');
      if (!target) return false;
      target.click();
    } });
    register({ id: 'ext-tuiqiao', label: '推敲', icon: 'nib', open() {
      const target = findEntry('tuiqiao-wand') || findEntry('tuiqiao-gate') || findEntry('tuiqiao-open');
      if (!target) return false;
      target.click();
    } });
    library = createButtonLibrary({
      getReadingMessage: dependencies.getReadingMessage,
      getHostContext: dependencies.getHostContext, getToolbarCount: dependencies.getToolbarCount,
      getButtonSettings: dependencies.getButtonSettings, saveButtonSettings: dependencies.saveButtonSettings,
      refreshButtonLayout: dependencies.refreshButtonLayout, toastInfo: dependencies.toastInfo,
    }, def => register(def, true), listPanelButtons, refresh);
    library.mount();
    window[key] = api;
    window.dispatchEvent(new Event(eventName));
    return () => {
      library.dispose();
      for (const entry of panels.values()) entry.detach();
      panels.clear();
      if (window[key] === api) delete window[key];
      api = null;
      window.dispatchEvent(new Event(eventName));
    };
  }
  return { showButtonLibrary: (...args) => library?.show(...args), mountPanelButtons, listPanelButtons, openPanelButton };
}
