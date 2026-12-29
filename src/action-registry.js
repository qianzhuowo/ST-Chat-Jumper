import { listScriptButtons } from './script-buttons.js';
import { listQuickReplies } from './provider-buttons.js';
import { ACTION_CATALOG, toolbarTarget } from './action-catalog.js';
export const requiredServices = ['handleAction', 'isSelectionCurrent', 'isSwipePreviewerAvailable', 'toastInfo', 'getToolbarCount', 'refreshButtonLayout'];

// No DOM clicks, eval, or host-private imports. Future action providers register
// a namespaced ID and handler and keep their own host capability checks.
// Built-in plugin actions come from action-catalog.js, so a new catalog entry is
// automatically available to the radial settings picker.
export function createFeature({ dependencies }) {
  const actions = new Map();
  // Host extensions a catalog action can require (`requires` in action-catalog.js).
  const requirements = { swipePreviewer: () => dependencies.isSwipePreviewerAvailable() };
  function registerShortcutAction(action) {
    if (!action || !/^[\w-]+$/.test(action.type) || typeof action.id !== 'string' || !action.id || typeof action.execute !== 'function') throw new TypeError('Invalid shortcut action');
    const key = `${action.type}:${action.id}`;
    if (actions.has(key)) throw new Error(`Duplicate shortcut action: ${key}`);
    const entry = { ...action };
    actions.set(key, entry);
    return () => actions.get(key) === entry && actions.delete(key);
  }
  for (const item of ACTION_CATALOG) registerShortcutAction({
    type: 'plugin', id: item.id, label: item.label, icon: item.icon, requires: item.requires,
    execute: options => dependencies.handleAction(item.run || item.id, options),
  });
  function publishButtonApi() {
    function registerButton({ id, label, icon, execute }) {
      if (!/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)+$/.test(id) || typeof id !== 'string' || id.length > 100 || typeof label !== 'string' || !label.trim()) {
        throw new TypeError('Expected namespaced button id (extension.button) and label');
      }
      const remove = registerShortcutAction({ type: 'external', id, label: label.trim(), icon, execute });
      dependencies.refreshButtonLayout();
      return () => { if (remove()) dependencies.refreshButtonLayout(); };
    }
    window.STChatJumper = Object.freeze({ registerButton });
    window.dispatchEvent(new CustomEvent('stcj:ready'));
  }
  function resolveShortcut(ref) {
    if (ref?.type === 'script') return listScriptButtons().find(a => a.id === ref.id);
    if (ref?.type === 'qr') return listQuickReplies().find(a => a.id === ref.id);
    return actions.get(ref?.type + ':' + ref?.id);
  }
  function listShortcutActions() { return [...actions.values(), ...listScriptButtons(), ...listQuickReplies()].map(({ type, id, label, icon }) => ({ type, id, label, icon })); }
  // Registered, and its required host extension (if any) is currently available.
  function isShortcutActionAvailable(ref) {
    const action = resolveShortcut(ref);
    return !!action && (!action.requires || !!requirements[action.requires]?.());
  }
  async function executeShortcutAction(ref, selectionInfo) {
    const action = resolveShortcut(ref);
    if (!action) { dependencies.toastInfo('此按钮尚未注册或已失效'); return false; }
    // Never let a stale target fall through to the current (or, for delete, last) floor.
    // Unrelated actions and third-party providers never receive selected chat text.
    const usesSelection = action.type === 'plugin' && ['quickEdit', 'quickDelete', 'swipePreview', 'render'].includes(action.id);
    if (usesSelection && selectionInfo && !dependencies.isSelectionCurrent(selectionInfo)) {
      dependencies.toastInfo('选中的消息已变化，请重新选中文字。');
      return false;
    }
    try {
      const index = toolbarTarget(ref);
      if (typeof index === 'number' && index >= dependencies.getToolbarCount()) {
        dependencies.toastInfo('当前设备未启用第 ' + (index + 1) + ' 条悬浮条。');
        return false;
      }
      if (index !== undefined) await action.execute({ index });
      else if (usesSelection) await action.execute({ selectionInfo });
      else await action.execute();
      return true;
    }
    catch (error) { console.warn('[STCJ] Shortcut action failed', error); dependencies.toastInfo('按钮执行失败，请检查当前聊天状态'); return false; }
  }
  function shortcutIcon(ref) { return resolveShortcut(ref)?.icon; }
  return { shortcutIcon, publishButtonApi, registerShortcutAction, listShortcutActions, isShortcutActionAvailable, executeShortcutAction };
}
