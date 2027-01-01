import { normalizeRows, selectionSettings, devices } from './selection-layout.js';
import { EXT_SETTINGS_KEY } from './constants.js';
import { normalizeRadialConfig } from './radial-config.js';
import { readUserJson, writeUserJson } from './user-file.js';

// Saved schemes live together in one user file (see user-file.js), split into three kinds
// that are saved and applied independently:
//   actions     — every primary/secondary wheel with its sectors, actions and icon references;
//   appearances — palette, shape, centre core and base radius;
//   selections  — rows of selection shortcuts, separators and one-level menus.
export const SCHEME_FILE = 'stcj-radial-schemes.json';
export const SCHEME_LIMIT = 30;
export const SCHEME_FORMAT = 'stcj-radial-schemes';
export const requiredServices = ['getRadialConfig', 'saveRadialConfig'];

const ID_RE = /^[\w-]{1,40}$/;
const label = (value, fallback) => String(value || fallback).trim().slice(0, 40) || fallback;
export function newSchemeId(prefix, existing) {
  const used = new Set(existing.map(s => s.id));
  let id; do id = prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); while (used.has(id));
  return id;
}
export function normalizeActionScheme(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.menus)) return null;
  return { id: ID_RE.test(raw.id) ? raw.id : '', label: label(raw.label, '动作方案'), menus: normalizeRadialConfig({ menus: raw.menus }).menus };
}
export function normalizeAppearanceScheme(raw) {
  if (!raw || typeof raw !== 'object' || !raw.appearance || typeof raw.appearance !== 'object') return null;
  const normalized = normalizeRadialConfig({ appearance: raw.appearance, radius: raw.radius });
  return { id: ID_RE.test(raw.id) ? raw.id : '', label: label(raw.label, '外观方案'), appearance: normalized.appearance, radius: normalized.radius };
}
export function normalizeSelectionScheme(raw) {
  const rows = normalizeRows(raw?.rows);
  return rows.length ? { id: ID_RE.test(raw.id || '') ? raw.id : '', label: label(raw.label, '选区工具栏'), rows } : null;
}
function normalizeList(list, normalize, prefix) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const scheme = normalize(raw);
    if (!scheme) continue;
    if (!scheme.id || out.some(s => s.id === scheme.id)) scheme.id = newSchemeId(prefix, out);
    out.push(scheme);
    if (out.length >= SCHEME_LIMIT) break;
  }
  return out;
}
export function normalizeSchemeLibrary(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { actions: normalizeList(r.actions, normalizeActionScheme, 'a'), appearances: normalizeList(r.appearances, normalizeAppearanceScheme, 'p'),
    selections: normalizeList(r.selections, normalizeSelectionScheme, 's') };
}
// Former combined schemes (settings.json radial.schemes) become one action and one appearance scheme each.
export function splitLegacySchemes(schemes) {
  const actions = [], appearances = [];
  for (const s of Array.isArray(schemes) ? schemes : []) {
    if (!s || typeof s !== 'object') continue;
    if (Array.isArray(s.menus)) actions.push({ label: s.label, menus: s.menus });
    if (s.appearance) appearances.push({ label: s.label, appearance: s.appearance, radius: s.radius });
  }
  return normalizeSchemeLibrary({ actions, appearances });
}
// Adds incoming schemes after the existing ones. Never overwrites: duplicate names get a numeric suffix,
// ids are always regenerated. Returns how many were added and skipped for the limit.
export function mergeSchemeLibrary(base, incoming) {
  const result = normalizeSchemeLibrary(base); const add = normalizeSchemeLibrary(incoming);
  let added = 0, skipped = 0;
  for (const [kind, prefix] of [['actions', 'a'], ['appearances', 'p'], ['selections', 's']]) {
    for (const scheme of add[kind]) {
      if (result[kind].length >= SCHEME_LIMIT) { skipped++; continue; }
      let name = scheme.label, n = 2;
      while (result[kind].some(s => s.label === name)) name = `${scheme.label.slice(0, 34)} (${n++})`;
      result[kind].push({ ...scheme, id: newSchemeId(prefix, result[kind]), label: name });
      added++;
    }
  }
  return { library: result, added, skipped };
}
/** Accepts a scheme export file, a full-config backup with legacy `schemes`, or a bare library. */
export function readSchemeImport(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('不是有效的方案文件');
  if (raw.format === SCHEME_FORMAT || Array.isArray(raw.actions) || Array.isArray(raw.appearances) || Array.isArray(raw.selections)) return normalizeSchemeLibrary(raw);
  if (Array.isArray(raw.schemes)) return splitLegacySchemes(raw.schemes);
  throw new Error('文件中没有可用方案');
}
export async function importSchemeFile(text, selectionOnly, base, mergeImportedIcons, saveLibrary) {
  if (text.length > 2000000) throw new Error('文件超过 200 万字符上限');
  const raw = JSON.parse(text);
  const data = readSchemeImport(raw);
  const incoming = selectionOnly ? { selections: data.selections } : data;
  const { library, added, skipped } = mergeSchemeLibrary(base, incoming);
  if (!added) throw new Error(skipped ? `方案已达 ${SCHEME_LIMIT} 套上限` : '文件中没有可导入的方案');
  const imported = Object.fromEntries(['actions', 'appearances', 'selections'].map(k => [k, library[k].slice(base[k].length)]));
  const icons = raw.icons || raw.customIcons;
  const iconNote = mergeImportedIcons({ ...imported, icons });
  await saveLibrary(library);
  return `已导入 ${added} 套方案${skipped ? `，跳过 ${skipped} 套` : ''}${iconNote}`;
}

export function schemeExport(library, icons = []) {
  return { format: SCHEME_FORMAT, version: 1, ...normalizeSchemeLibrary(library), icons };
}

// Append snapshots before switching bindings. A failed/partial write must never
// publish an id that is not yet in the user's file. Both devices can share an id.
export function mergeSelectionBackup(base, raw) {
  const settings = selectionSettings(raw.selectionActions);
  const old = raw.selectionActions?.items;
  const incoming = Array.isArray(old) ? [{ id: 'legacy', label: '我的选区工具栏', rows: [{ items: old }] }] : raw.selections;
  if (Array.isArray(old)) settings.pc.scheme = settings.mobile.scheme = 'legacy';
  const schemes = normalizeSchemeLibrary({ selections: incoming }).selections;
  const used = schemes.filter(s => Object.keys(devices).some(d => settings[d].scheme === s.id));
  const { library, added, skipped } = mergeSchemeLibrary(base, { selections: used });
  if (skipped) throw new Error('选区方案库已满，请先清理未使用的方案');
  const appended = library.selections.slice(base.selections.length);
  for (const d of Object.keys(devices)) {
    if (!settings[d].scheme) continue;
    const entry = appended[used.findIndex(s => s.id === settings[d].scheme)];
    if (!entry) throw new Error('备份中缺少选区方案');
    settings[d].scheme = entry.id;
  }
  return { library, settings, added };
}

export function createFeature({ dependencies }) {
  let library = normalizeSchemeLibrary(), saving = false, loading = null, loaded = false, lastError = '';
  const listeners = new Set();
  const notify = () => listeners.forEach(fn => { try { fn(); } catch { /* listener errors stay local */ } });
  async function persist(next) {
    const normalized = normalizeSchemeLibrary(next);
    if (saving) throw new Error('方案正在保存，请稍后重试');
    saving = true;
    try { await writeUserJson(SCHEME_FILE, { version: 1, ...normalized }, '方案文件'); }
    finally { saving = false; }
    library = normalized; loaded = true; lastError = ''; notify();
    return getSchemeLibrary();
  }
  // Loads the file, then moves legacy combined schemes out of settings.json. They are only removed
  // from settings after the file write succeeded, so a failed write never loses data.
  async function loadSchemeLibrary(force = false) {
    if (loading) return loading;
    if (loaded && !force) return getSchemeLibrary();
    loading = (async () => {
      try {
        library = normalizeSchemeLibrary(await readUserJson(SCHEME_FILE, '方案文件'));
        const ctx = window.SillyTavern?.getContext?.();
        const ext = ctx?.extensionSettings?.[EXT_SETTINGS_KEY];
        if (Array.isArray(ext?.selectionActions?.items)) {
          const next = mergeSelectionBackup(library, ext);
          await persist(next.library);
          ext.selectionActions = next.settings;
          ctx.saveSettingsDebounced?.();
        }
        loaded = true; lastError = '';
        const config = dependencies.getRadialConfig();
        if (config.schemes.length) {
          await persist(mergeSchemeLibrary(library, splitLegacySchemes(config.schemes)).library);
          dependencies.saveRadialConfig({ ...dependencies.getRadialConfig(), schemes: [] });
        }
      } catch (error) { lastError = error.message || String(error); }
      finally { loading = null; notify(); }
      return getSchemeLibrary();
    })();
    return loading;
  }
  function getSchemeLibrary() { return JSON.parse(JSON.stringify(library)); }
  function saveSchemeLibrary(next) {
    if (!loaded) return Promise.reject(new Error(lastError || '方案尚未加载'));
    return persist(next);
  }
  function onSchemeLibraryChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function schemeLibraryStatus() { return { loaded, error: lastError, actions: library.actions.length, appearances: library.appearances.length, selections: library.selections.length }; }
  return { loadSchemeLibrary, saveSchemeLibrary, getSchemeLibrary, onSchemeLibraryChange, schemeLibraryStatus };
}
