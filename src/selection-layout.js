import { ACTION_TYPES } from './action-catalog.js';
import { isIconId } from './icon-library.js';

export const devices = { pc: 'PC', mobile: '手机' };
export const modes = { text: '图文', icon: '仅图标', hover: '悬停显字' };
export const defaultNames = { copySelection: '复制', quickEdit: '编辑', replaceSelection: '替换', togglePin: '收藏' };
export const currentDevice = () => window.matchMedia('(pointer: coarse)').matches ? 'mobile' : 'pc';
export const defaultRows = () => [{ items: Object.keys(defaultNames).map(id => ({ type: 'plugin', id })) }];
export const refKey = ref => `${ref.type}:${ref.id}`;

// Stored cells are references, never provider definitions, markup or executable content.
function cell(raw, child = false) {
  if (raw?.separator === true) return { separator: true };
  const item = {};
  if (!child && Array.isArray(raw?.children)) {
    // Legacy menus carried an action too. Only their children are executable.
    item.children = raw.children.map(c => cell(c, true)).filter(c => c && !c.separator);
    if (!item.children.length) return null;
  } else {
    if (typeof raw?.id !== 'string' || !raw.id || typeof raw.type !== 'string' ||
        raw.type === 'empty' || !Object.hasOwn(ACTION_TYPES, raw.type)) return null;
    item.type = raw.type; item.id = raw.id;
  }
  if (isIconId(raw.iconId)) item.iconId = raw.iconId;
  if (typeof raw.name === 'string' && raw.name.trim()) item.name = raw.name.trim().slice(0, 40);
  return item;
}
export function normalizeRows(rows) {
  const result = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(row?.items)) continue;
    result.push({ ...(result.length && row.line ? { line: true } : {}), items: row.items.map(c => cell(c)).filter(Boolean) });
  }
  return result;
}
export function* selectionRefs(schemes) {
  for (const scheme of Array.isArray(schemes) ? schemes : []) {
    for (const row of Array.isArray(scheme?.rows) ? scheme.rows : []) {
      for (const item of Array.isArray(row?.items) ? row.items : []) {
        if (!item || item.separator) continue;
        yield item;
        if (Array.isArray(item.children)) yield* item.children.filter(c => c && !c.separator);
      }
    }
  }
}
export function selectionSettings(raw) {
  const result = { enabled: raw?.enabled === true, inEditor: raw?.inEditor === true };
  for (const device of Object.keys(devices)) {
    const profile = raw?.[device];
    const fallback = Array.isArray(raw?.items) ? (raw.iconsOnly ? 'icon' : 'text') : device === 'mobile' ? 'icon' : 'text';
    result[device] = { scheme: typeof profile?.scheme === 'string' ? profile.scheme : '',
      mode: typeof profile?.mode === 'string' && Object.hasOwn(modes, profile.mode) ? profile.mode : fallback };
  }
  return result;
}
export function selectionRows(library, id) {
  return id ? library.selections.find(s => s.id === id)?.rows : defaultRows();
}
export function selectionBackup(library, settings) {
  const used = new Set(Object.keys(devices).map(device => settings[device].scheme).filter(Boolean));
  const selections = library.selections.filter(s => used.has(s.id));
  if (used.size !== selections.length) throw new Error('选区方案尚未加载或已丢失');
  return { selectionActions: settings, selections };
}
