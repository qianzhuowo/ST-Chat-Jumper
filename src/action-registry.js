import { ACTION_CATALOG, toolbarTarget } from './action-catalog.js';
export const requiredServices = ['handleAction', 'isSelectionCurrent', 'isSwipePreviewerAvailable', 'toastInfo', 'getToolbarCount'];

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
    actions.set(key, { ...action });
    return () => actions.delete(key);
  }
  for (const item of ACTION_CATALOG) registerShortcutAction({
    type: 'plugin', id: item.id, label: item.label, icon: item.icon, requires: item.requires,
    execute: options => dependencies.handleAction(item.run || item.id, options),
  });
  function listShortcutActions() { return [...actions.values()].map(({ type, id, label, icon }) => ({ type, id, label, icon })); }
  // Registered, and its required host extension (if any) is currently available.
  function isShortcutActionAvailable(ref) {
    const action = actions.get(`${ref?.type}:${ref?.id}`);
    return !!action && (!action.requires || !!requirements[action.requires]?.());
  }
  async function executeShortcutAction(ref, selectionInfo, heldRow) {
    const action = actions.get(`${ref?.type}:${ref?.id}`);
    if (!action) { dependencies.toastInfo('此轮盘动作尚未注册或不可用'); return false; }
    // Never let a stale target fall through to the current (or, for delete, last) floor.
    // Unrelated actions and third-party providers never receive selected chat text.
    const usesSelection = action.type === 'plugin' && ['quickEdit', 'quickDelete', 'swipePreview'].includes(action.id);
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
      if (heldRow && action.type === 'plugin' && ['ext-tuiqiao-lens','ext-baibai-tag'].includes(action.id)) {
        const row = heldRow();
        if (!row) { dependencies.toastInfo('未能确认长按的消息，请在目标楼层重新长按。'); return false; }
        return (await action.execute({ row })) !== false;
      }
      if (index !== undefined) await action.execute({ index });
      else if (usesSelection) await action.execute({ selectionInfo });
      else return (await action.execute()) !== false;
      return true;
    }
    catch (error) { console.warn('[STCJ] Shortcut action failed', error); dependencies.toastInfo('轮盘动作执行失败，请检查当前聊天状态'); return false; }
  }
  return { registerShortcutAction, listShortcutActions, isShortcutActionAvailable, executeShortcutAction };
}
