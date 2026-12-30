import { renderMessageBlocks } from './render-message.js';
import * as constants from './constants.js';

// Explicit cross-feature service contract; linked once by application.js.
export const requiredServices = [
  "getHostContext", "toastInfo",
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
  async function handleAction(action, { index = 0, selectionInfo } = {}) {
    const lastId = ['recent1', 'recent2', 'recent3'].includes(action) ? dependencies.getLastMessageId() : null;

    switch (action) {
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
