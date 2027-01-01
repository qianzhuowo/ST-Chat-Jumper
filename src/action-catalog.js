import { ICONS, MAX_TOOLBARS } from './constants.js';

// Single source of truth for plugin actions shared by the floating toolbar and the
// radial menu. Add a new feature action here once: the shortcut registry, radial
// settings picker and radial icons pick it up automatically. `icon` is a key of the
// trusted constants.ICONS table (or [key, argument] for parameterised icons).
export const ACTION_CATALOG = Object.freeze([
  { id: 'prev', label: '上一楼', icon: 'chevronUp' },
  { id: 'next', label: '下一楼', icon: 'chevronDown' },
  { id: 'recent1', label: '最新楼', icon: ['num', 1] },
  { id: 'recent2', label: '最近第2楼', icon: ['num', 2] },
  { id: 'recent3', label: '最近第3楼', icon: ['num', 3] },
  { id: 'render', floorTarget: true, label: '渲染前端界面', icon: 'eye' },
  { id: 'copySelection', floorTarget: true, selectionEdit: true, label: '复制选区', icon: 'copy' },
  { id: 'replaceSelection', floorTarget: true, selectionEdit: true, label: '替换选区', icon: 'replace' },
  { id: 'deleteSelection', floorTarget: true, selectionEdit: true, label: '删除选中内容', icon: ['num', '⌫'] },
  { id: 'quoteSelection', floorTarget: true, selectionEdit: true, label: '加中文引号', icon: ['num', '“”'] },
  { id: 'boldSelection', floorTarget: true, selectionEdit: true, label: '加粗', icon: ['num', '𝐁'] },
  { id: 'italicSelection', floorTarget: true, selectionEdit: true, label: '斜体', icon: ['num', '𝐼'] },
  { id: 'quickEdit', floorTarget: true, label: '编辑', icon: 'pencil' },
  { id: 'quickDelete', floorTarget: true, label: '快速删除', icon: 'trash' },
  { id: 'quickPage', label: '快速翻页(右)', icon: 'fastForward' },
  { id: 'quickPageLeft', label: '快速翻页(左)', icon: 'fastBackward' },
  { id: 'showRange', label: '跳转/区间显示', icon: 'range' },
  { id: 'rangePrev', label: '区间上一页', icon: 'chevronLeft' },
  { id: 'rangeNext', label: '区间下一页', icon: 'chevronRight' },
  { id: 'resetRange', label: '恢复区间', icon: 'restore' },
  { id: 'currentHead', floorTarget: true, label: '对齐到头部', icon: 'head' },
  { id: 'currentTail', floorTarget: true, label: '对齐到尾部', icon: 'tail' },
  // `live: 'floor'` marks an action whose button/cell shows the live current floor
  // (navigation.watchCurrentFloor) instead of its icon; the icon is used in pickers.
  { id: 'currentFloor', label: '当前楼层序号', icon: 'hash', live: 'floor' },
  { id: 'toggleOutline', label: '楼层大纲', icon: 'outline' },
  // `requires` names a host extension the action drives; the toolbar settings and radial
  // picker only offer it while that extension is available (action-registry checks it).
  { id: 'swipePreview', floorTarget: true, label: '分支预览 (Swipe Previewer)', icon: 'layers', requires: 'swipePreviewer' },
  { id: 'toggleCollapse', defaultTarget: 0, label: '收起/展开', icon: 'minus' },
  { id: 'toggleOrientation', defaultTarget: 0, label: '横/竖布局切换', icon: 'horizontal' },
  { id: 'togglePin', floorTarget: true, label: '点选收藏', icon: 'pin' },
  { id: 'toggleFavPanel', label: '最近收藏', icon: 'note', run: 'openFavoritesManager' },
  { id: 'openFavoritesManager', label: '收藏管理', icon: 'folder' },
  // Radial-only: calls the same service as the settings「一键隐藏悬浮条」button.
  { id: 'toggleToolbar', label: '隐藏/显示悬浮条', icon: 'eyeOff', defaultTarget: 'all' },
]);

// Targets use the same zero-based indexes as the live bars. Never clamp to the
// current device's count: another device may have more bars enabled.
export function toolbarTarget(ref) {
  const fallback = ref?.type === 'plugin' ? findCatalogAction(ref.id)?.defaultTarget : undefined;
  if (fallback === undefined) return undefined;
  const target = ref.target;
  return target === 'all' || (Number.isInteger(target) && target >= 0 && target < MAX_TOOLBARS) ? target : fallback;
}

// Action kinds a radial cell can hold. Future kinds (host commands, character
// actions, ...) are added here; the inspector title and type picker read this map.
export const ACTION_TYPES = Object.freeze({
  empty: { label: '空动作' },
  plugin: { label: '插件动作' },
  external: { label: '第三方按钮' },
  qr: { label: '快捷回复 (QR)' },
  script: { label: '自定义脚本' },
});
export function actionTypeOf(item) {
  if (item?.action) return item.action.type || 'plugin';
  return item?.submenu ? 'submenu' : 'empty';
}
export function actionTypeLabel(item) {
  const type = actionTypeOf(item);
  if (type === 'submenu') return '二级动作组';
  const label = ACTION_TYPES[type]?.label || `${type} 动作`;
  return item?.submenu ? `${label} · 含二级` : label;
}

const byId = new Map(ACTION_CATALOG.map(entry => [entry.id, entry]));
export function findCatalogAction(id) { return byId.get(id) || null; }
// Live display kind of a plugin action reference (or cell action), e.g. 'floor'; null otherwise.
export function actionLiveKind(actionRef) {
  if (!actionRef || (actionRef.type && actionRef.type !== 'plugin')) return null;
  return byId.get(typeof actionRef === 'string' ? actionRef : actionRef.id)?.live || null;
}
// Text shown for a live floor value: the 0-based mesid like the host's own "#N".
export function formatLiveFloor(floor) {
  return Number.isInteger(floor?.id) ? String(floor.id) : '—';
}
// Returns only markup from the trusted ICONS table; never user-provided strings.
export function iconSvg(icon) {
  const [name, arg] = Array.isArray(icon) ? icon : [icon];
  const value = typeof name === 'string' && Object.prototype.hasOwnProperty.call(ICONS, name) ? ICONS[name] : '';
  return typeof value === 'function' ? value(arg) : value || '';
}
export function actionIconSvg(actionRef) {
  if (!actionRef || (actionRef.type && actionRef.type !== 'plugin')) return '';
  const entry = byId.get(typeof actionRef === 'string' ? actionRef : actionRef.id);
  return entry ? iconSvg(entry.icon) : '';
}
