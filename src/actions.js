import { renderMessageBlocks } from './render-message.js';
import * as constants from './constants.js';

// Explicit cross-feature service contract; linked once by application.js.
export const requiredServices = [
  "getHostContext", "toastInfo", "showHostDialog", "replaceSelectedText", "getSelectionInfo",
  "alignCurrentMessage",
  "getAnchorMesId",
  "getLastMessageId",
  "handleQuickEditAction",
  "jumpToMessage",
  "openFavoritesManager",
  "openSwipePreviewer",
  "quickFlipLatestMessagePage",
  "requestNativeMessageDelete",
  "restoreDefaultRangeView",
  "setFavPanelOpen",
  "shiftFloorRange",
  "showFloorRange",
  "toggleToolbarVisibility",
  "toggleCollapse",
  "toggleOrientation",
  "toggleOutline",
  "saveFloorFavorite", "togglePinMode"
];

export function createFeature({ state, dependencies }) {
  let armed;
  function confirmRemoval(info, trigger) {
    const previous = armed;
    previous?.reset();
    const { source, selectionCtx } = info;
    if (previous && previous.trigger === trigger && previous.until >= Date.now() &&
        previous.source.message === source.message && previous.source.container === source.container &&
        previous.source.swipe === source.swipe && previous.source.chatId === source.chatId && previous.source.text === source.text &&
        previous.selectionCtx.displayText === selectionCtx.displayText && previous.selectionCtx.start === selectionCtx.start &&
        previous.selectionCtx.end === selectionCtx.end) return true;
    const controller = new AbortController();
    const timer = setTimeout(reset, 3000);
    timer.unref?.();
    function reset() {
      controller.abort(); clearTimeout(timer); armed = null;
      trigger?.classList.remove('stcj-delete-armed');
    }
    armed = { trigger, source, selectionCtx, reset, until: Date.now() + 3000 };
    trigger?.classList.add('stcj-delete-armed');
    const listen = (type, fn) => document.addEventListener?.(type, fn, { capture: true, signal: controller.signal });
    if (trigger) listen('pointerdown', e => { if (!trigger.contains(e.target)) reset(); });
    listen('keydown', e => { if (e.key === 'Escape') reset(); });
    listen('selectionchange', event => {
      if (!trigger?.closest('.stcj-action-search') || event.target === source.container) reset();
    });
    dependencies.toastInfo('再点删除（3 秒内）');
    return false;
  }
  async function handleAction(action, { index = 0, selectionInfo, trigger } = {}) {
    if (action !== 'deleteSelection') armed?.reset();
    const lastId = ['recent1', 'recent2', 'recent3'].includes(action) ? dependencies.getLastMessageId() : null;

    switch (action) {
      case 'copySelection':
      case 'deleteSelection':
      case 'quoteSelection':
      case 'boldSelection':
      case 'italicSelection':
      case 'replaceSelection': {
        const info = selectionInfo === undefined ? dependencies.getSelectionInfo() : selectionInfo;
        const text = info?.selectionCtx?.selectedText;
        if (!text?.trim()) { dependencies.toastInfo('请先选中一条消息中的正文。'); return false; }
        if (action === 'copySelection') {
          try { await navigator.clipboard.writeText(text); }
          catch { dependencies.toastInfo('无法访问剪贴板，请使用系统复制。'); return false; }
          dependencies.toastInfo('已复制选区');
          return true;
        }
        let next;
        if (action === 'deleteSelection') {
          if (!confirmRemoval(info, trigger)) return false;
          next = '';
        } else if (action === 'replaceSelection') {
          next = await dependencies.showHostDialog('INPUT', '替换选区（留空将删除选中文字）', text);
        } else if (action === 'quoteSelection') {
          next = `“${text}”`;
        } else {
          const marker = action === 'boldSelection' ? '**' : '*';
          next = text.replace(text.trim(), body => `${marker}${body}${marker}`);
        }
        if (typeof next !== 'string' || next === text) return false;
        try { await dependencies.replaceSelectedText(info, /^[\s\S]+$/g, () => next); }
        catch (error) { dependencies.toastInfo(error.message); return false; }
        return true;
      }
      case 'render':
        return renderMessageBlocks(dependencies.getHostContext(), selectionInfo, dependencies.toastInfo);
      // 最近 3 楼：统一跳到“头部”
      case 'recent3':
        return dependencies.jumpToMessage(lastId - 2, 'start');
      case 'recent2':
        return dependencies.jumpToMessage(lastId - 1, 'start');
      case 'recent1':
        return dependencies.jumpToMessage(lastId, 'start');
      case 'quickPage':
        return dependencies.quickFlipLatestMessagePage('right');
      case 'quickPageLeft':
        return dependencies.quickFlipLatestMessagePage('left');

      case 'toggleToolbar':
        return dependencies.toggleToolbarVisibility(index);

      // 收起/展开
      case 'toggleCollapse':
        dependencies.toggleCollapse(index);
        return;

      // 楼层区间显示 / 恢复默认
      case 'showRange':
        return dependencies.showFloorRange();
      case 'rangePrev':
        return dependencies.shiftFloorRange('prev');
      case 'rangeNext':
        return dependencies.shiftFloorRange('next');
      case 'resetRange':
        return dependencies.restoreDefaultRangeView();
      case 'editRange':
        return dependencies.showFloorRange();

      // 布局切换
      case 'toggleOrientation':
        dependencies.toggleOrientation(index);
        return;

      // 收藏：打开面板并进入点选
      case 'togglePin':
        if (selectionInfo) return dependencies.saveFloorFavorite(selectionInfo.mesId);
        dependencies.togglePinMode(index);
        return;

      case 'openFavoritesManager':
        dependencies.openFavoritesManager();
        return;

      // 最近收藏：展开/收起
      case 'toggleFavPanel':
        dependencies.setFavPanelOpen(!state.favorites.favPanelOpen, index);
        return;

      // 上一楼/下一楼：跳到“头部”
      case 'prev': {
        const anchor = dependencies.getAnchorMesId();
        return dependencies.jumpToMessage(anchor - 1, 'start');
      }
      case 'next': {
        const anchor = dependencies.getAnchorMesId();
        return dependencies.jumpToMessage(anchor + 1, 'start');
      }

      // H/L：对齐“当前楼层”的头部/尾部
      case 'currentHead':
        return dependencies.alignCurrentMessage('start', selectionInfo?.mesEl);
      case 'currentTail':
        return dependencies.alignCurrentMessage('end', selectionInfo?.mesEl);

      // 当前楼层序号：只做展示，点击是空动作
      case 'currentFloor':
        return;

      // 楼层大纲面板
      case 'toggleOutline':
        dependencies.toggleOutline();
        return;

      // Swipe Previewer 联动：选中楼层或当前楼层的分支预览
      case 'swipePreview':
        dependencies.openSwipePreviewer(selectionInfo);
        return;

      // ✏️ 快速编辑（选中内容可高亮定位）
      case 'quickEdit':
        return dependencies.handleQuickEditAction(selectionInfo);
      case 'quickDelete':
        return dependencies.requestNativeMessageDelete(selectionInfo);

      default:
        return;
    }
  }

  return { handleAction };
}
