import { findCatalogAction } from './action-catalog.js';
import { EXT_SETTINGS_KEY } from './constants.js';
import { currentDevice, selectionRows, selectionRefs, selectionSettings } from './selection-layout.js';
import { openActionSearch } from './action-search.js';
import { renderSelectionView } from './selection-view.js';
import { createSelectionEditor } from './selection-editor.js';
import { frameGeometry } from './frame-bridge.js';

export const requiredServices = [
  'editorSelectionRect', 'getHostContext', 'loadIconLibrary', 'onIconLibraryChange', 'getChatContainer', 'getSelectionInfo', 'isSelectionCurrent', 'listenChatSurface',
  'loadSchemeLibrary', 'saveSchemeLibrary', 'getSchemeLibrary', 'schemeLibraryStatus', 'onSchemeLibraryChange',
  'executeShortcutAction', 'isShortcutActionAvailable', 'listShortcutActions', 'shortcutIcon',
];

// Geometry only. The host owns the floating surface, even for a range inside a card.
function position(bar, rect, frame, chat, touch) {
  const view = window.visualViewport;
  const left = (view?.offsetLeft ?? 0) + 6, top = (view?.offsetTop ?? 0) + 6;
  const right = left + (view?.width ?? innerWidth) - 12, bottom = top + (view?.height ?? innerHeight) - 12;
  const clip = chat.getBoundingClientRect();
  let x1 = Math.max(left, clip.left), x2 = Math.min(right, clip.right);
  let y1 = Math.max(top, clip.top), y2 = Math.min(bottom, clip.bottom);
  if (frame) {
    const g = frameGeometry(frame);
    x1 = Math.max(x1, g.left); x2 = Math.min(x2, g.left + frame.clientWidth * g.sx);
    y1 = Math.max(y1, g.top); y2 = Math.min(y2, g.top + frame.clientHeight * g.sy);
    rect = { left: g.left + rect.left * g.sx, right: g.left + rect.right * g.sx,
      top: g.top + rect.top * g.sy, bottom: g.top + rect.bottom * g.sy };
  }
  x1 = Math.max(x1, rect.left); x2 = Math.min(x2, rect.right);
  y1 = Math.max(y1, rect.top); y2 = Math.min(y2, rect.bottom);
  if (x1 >= x2 || y1 >= y2) return false;
  bar.style.maxWidth = `${right - left}px`;
  bar.style.maxHeight = `${bottom - top}px`;
  bar.hidden = false;
  const { width, height } = bar.getBoundingClientRect();
  if (!width) return false;
  const gap = touch ? 38 : 9;
  let x = Math.max(left, Math.min(right - width, (x1 + x2 - width) / 2));
  let y = y2 + gap;
  if (y + height > bottom) {
    if (y1 - gap - height >= top) y = y1 - gap - height;
    else if (x2 + gap + width <= right || x1 - gap - width >= left) {
      x = x2 + gap + width <= right ? x2 + gap : x1 - gap - width;
      y = (y1 + y2 - height) / 2;
    } else {
      // A full-screen range has no free edge. Dock away from its visible handles.
      y = rect.bottom > bottom ? bottom - height : top;
      if (touch && rect.top <= top + height + gap && rect.bottom >= bottom - height - gap) y = (top + bottom - height) / 2;
    }
  }
  bar.dataset.placement = y >= y2 ? 'below' : 'above';
  bar.style.left = `${x}px`;
  bar.style.top = `${Math.max(top, Math.min(bottom - height, y))}px`;
  return true;
}

export function createFeature({ dependencies }) {
  let dispose, dismiss, revision = 0;
  function getSelectionSettings() { return selectionSettings(dependencies.getHostContext()?.extensionSettings?.[EXT_SETTINGS_KEY]?.selectionActions); }
  function saveSelectionSettings(data) {
    const ctx = dependencies.getHostContext();
    const ext = ctx.extensionSettings[EXT_SETTINGS_KEY] ??= {};
    ext.selectionActions = selectionSettings(data);
    ctx.saveSettingsDebounced?.();
    refreshSelectionActions();
  }
  function candidates(target) {
    return dependencies.listShortcutActions().map(action => {
      const plugin = action.type === 'plugin';
      if (plugin && !dependencies.isShortcutActionAvailable(action)) {
        return { ...action, disabled: true, reason: '依赖插件未启用或不可用' };
      }
      if (!target?.selectionCtx.editor) return action;
      if (plugin && action.id === 'quickEdit') return { ...action, label: '保存并关闭', useFullLabel: true };
      if (plugin && findCatalogAction(action.id)?.selectionEdit) return action;
      return { ...action, disabled: true, reason: '当前编辑状态下不可用' };
    });
  }
  function mountSelectionSettings(page, pickIcon, transfer) {
    return createSelectionEditor(page, {
      getSettings: getSelectionSettings, saveSettings: saveSelectionSettings, transfer, pickIcon, candidates,
      getLibrary: dependencies.getSchemeLibrary, loadLibrary: dependencies.loadSchemeLibrary,
      saveLibrary: dependencies.saveSchemeLibrary, libraryStatus: dependencies.schemeLibraryStatus,
      loadIcons: dependencies.loadIconLibrary, shortcutIcon: dependencies.shortcutIcon,
    });
  }

  function dismissSelectionActions() { dismiss?.(); }
  function destroySelectionActions() { revision++; dispose?.(); dispose = dismiss = null; }
  async function refreshSelectionActions() {
    destroySelectionActions();
    if (!getSelectionSettings().enabled) return;
    const token = revision;
    const library = await dependencies.loadSchemeLibrary();
    if (token !== revision || !dependencies.schemeLibraryStatus().loaded) return;
    const { inEditor } = getSelectionSettings();
    const { mode, scheme } = getSelectionSettings()[currentDevice()];
    const rows = selectionRows(library, scheme);
    if (!rows) return;
    const chat = dependencies.getChatContainer();
    const bar = document.createElement('div');
    bar.id = 'stcj-selection-actions'; bar.hidden = true;
    bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '选区工具栏');
    let selecting, settle, info, pressed, picker, raf, expanded, touch = false, dirty = false;
    const cleanups = [dependencies.onSchemeLibraryChange(refreshSelectionActions)];
    const sizes = new ResizeObserver(schedule);
    const changes = new MutationObserver(schedule);
    function clear() {
      clearTimeout(settle); dirty = false;
      bar.querySelector('.stcj-selection-tip:popover-open')?.hidePopover();
      const editor = info?.selectionCtx.editor;
      info = pressed = null; bar.hidden = true;
      if (expanded || editor) { expanded = null; renderButtons(); }
      sizes.disconnect(); changes.disconnect();
    }
    function schedule() { raf ??= requestAnimationFrame(update); }
    function selected() {
      if (selecting != null) return;
      dirty = true; schedule();
    }
    function selectionChanged() {
      if (selecting != null) return;
      // Native touch handles can change the range without sending pointer events.
      if (!touch) return selected();
      clear(); settle = setTimeout(selected, 90);
    }
    function cancelSelection() { selecting = null; clear(); }
    function update() {
      raf = null;
      if (dirty) {
        dirty = false;
        const next = dependencies.getSelectionInfo(inEditor);
        if (!next) return clear();
        // A repeated selectionchange must not renew a snapshot after a swipe/edit.
        if (!info || !sameRange(next)) {
          clear();
          info = next;
          if (next.selectionCtx.editor) renderButtons();
          sizes.observe(bar); sizes.observe(chat); sizes.observe(info.source.frame || info.source.container);
          changes.observe(info.source.container, { childList: true, subtree: true, characterData: true });
          changes.observe(chat, { childList: true });
        }
      }
      if (!info) return;
      const { frame, container } = info.source;
      if (!dependencies.isSelectionCurrent(info) || typeof info.source.text !== 'string' ||
          (frame && document.activeElement !== frame)) return clear();
      if (info.selectionCtx.editor) {
        if (document.activeElement !== container && !bar.contains(document.activeElement)) return clear();
        bar.hidden = !position(bar, dependencies.editorSelectionRect(container), frame, chat, touch);
        return;
      }
      const selection = container.ownerDocument.getSelection();
      if (selection?.rangeCount !== 1 || selection.isCollapsed) return clear();
      bar.hidden = !position(bar, selection.getRangeAt(0).getBoundingClientRect(), frame, chat, touch);
    }
    function sameRange(next) {
      return next?.source.container === info.source.container && (!next.selectionCtx.editor || next.selectionCtx.displayText === info.selectionCtx.displayText) && next.selectionCtx.start === info.selectionCtx.start && next.selectionCtx.end === info.selectionCtx.end;
    }
    async function activate(ref, row, parent, event) {
      const target = event.detail ? pressed : info;
      pressed = null;
      if (!target || target !== info || bar.hidden || !sameRange(dependencies.getSelectionInfo(inEditor))) return;
      if (ref?.children) {
        if (!dependencies.isSelectionCurrent(target)) return clear();
        expanded = expanded === ref ? null : ref;
        renderButtons(); schedule();
        if (!event.detail) bar.querySelector('.is-child button:not(:disabled)')?.focus({ preventScroll: true });
        return;
      }
      if (ref) {
        const done = await dependencies.executeShortcutAction(ref, target, event.currentTarget);
        if (parent && done && expanded === parent) { expanded = null; renderButtons(); schedule(); }
        return;
      }
      clear();
      if (!dependencies.isSelectionCurrent(target)) return;
      picker = openActionSearch(document.body, {
        title: '执行动作', actions: candidates(target).filter(a => !a.disabled), onExecute: (action, button) => dependencies.executeShortcutAction(action, target, button),
      });
      picker.addEventListener('close', () => { picker = null; }, { once: true });
    }
    function renderButtons() {
      renderSelectionView(bar, { rows, mode, actions: candidates(info), shortcutIcon: dependencies.shortcutIcon, activate, expanded });
    }
    renderButtons();
    if ([...selectionRefs([{ rows }])].some(ref => ref.iconId?.startsWith('user:'))) {
      cleanups.push(dependencies.onIconLibraryChange(renderButtons));
      void dependencies.loadIconLibrary();
    }
    bar.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      pressed = info;
      event.preventDefault();
    };
    bar.onpointercancel = () => { pressed = null; };
    document.body.append(bar);
    const on = (type, handler) => cleanups.push(dependencies.listenChatSurface(type, handler, true));
    on('selectionchange', selectionChanged);
    if (inEditor) {
      on('select', selectionChanged);
      on('input', ({ target }) => { if (target === info?.source.container) selected(); });
    }
    on('scroll', () => {
      if (!info) return;
      bar.querySelector('.stcj-selection-tip:popover-open')?.hidePopover();
      schedule();
    });
    on('focusin', ({ target }) => { if (info && !bar.contains(target)) selected(); });
    on('pointerdown', ({ event, target }) => {
      if (bar.contains(target)) return;
      if (event.button !== 0) return cancelSelection();
      if (!event.isPrimary && selecting != null) return;
      cancelSelection();
      touch = event.pointerType === 'touch';
      if (chat.contains(target)) selecting = event.pointerId;
    });
    on('pointerup', ({ event }) => {
      if (selecting !== event.pointerId) return;
      selecting = null; selected();
    });
    on('pointercancel', ({ event }) => {
      if (selecting === event.pointerId) cancelSelection();
    });
    const blur = () => { if (!document.hasFocus()) cancelSelection(); };
    window.addEventListener('blur', blur);
    cleanups.push(() => window.removeEventListener('blur', blur));
    on('keydown', ({ event }) => {
      touch = false;
      if (event.key !== 'Escape') return;
      if (!expanded) return cancelSelection();
      const index = rows.findIndex(r => r.items.includes(expanded));
      const cell = rows[index].items.indexOf(expanded);
      const focus = bar.contains(document.activeElement);
      expanded = null; renderButtons(); schedule();
      if (focus) bar.querySelector(`[data-row="${index}"] [data-cell="${cell}"]`)?.focus({ preventScroll: true });
    });
    for (const [target, type] of [[window, 'resize'], [window.visualViewport, 'resize'], [window.visualViewport, 'scroll']]) {
      target?.addEventListener(type, schedule);
      cleanups.push(() => target?.removeEventListener(type, schedule));
    }
    dismiss = () => { cancelSelection(); picker?.close(); };
    dispose = () => {
      dismiss(); cleanups.forEach(remove => remove());
      if (raf != null) cancelAnimationFrame(raf);
      bar.remove();
    };
  }
  return { getSelectionSettings, saveSelectionSettings, mountSelectionSettings, refreshSelectionActions, dismissSelectionActions, destroySelectionActions };
}
