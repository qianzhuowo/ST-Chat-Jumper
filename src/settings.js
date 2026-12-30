import { isIconId } from './icon-library.js';
import { isProviderButton } from './provider-buttons.js';
import * as constants from './constants.js';

// Explicit cross-feature service contract; linked once by application.js.
export const requiredServices = [
  "clamp",
  "normalizeFavoritePreviewMode"
];

export function createFeature({ state, dependencies }) {
  // Button layouts belong to the user's extension settings. The viewport and
  // orientation are device-specific, so they live with the other local geometry.
  function normalizeButtons(stored) {
    const missing = new Map(constants.CONFIGURABLE_BUTTONS.map(def => [def.id, def]));
    const buttons = [];
    for (const item of Array.isArray(stored) ? stored : []) {
      if (!missing.delete(item?.id)) {
        // Keep a configured reference across late provider loading, not its code or metadata.
        if (!isProviderButton(item?.id) || !item.enabled || buttons.some(b => b.id === item.id)) continue;
      }
      buttons.push({ id: item.id, enabled: item.enabled !== false,
        ...(isIconId(item.iconId) ? { iconId: item.iconId } : {}),
        order: Number.isFinite(item.order) ? item.order : buttons.length });
    }
    buttons.sort((a, b) => a.order - b.order);
    for (const def of missing.values()) buttons.push({ id: def.id, enabled: def.defaultEnabled });
    return buttons.map((item, order) => ({ ...item, order }));
  }

  function getDefaultButtonSettings() { return normalizeButtons([]); }

  function getButtonSettings(index = 0) {
    const ext = window.SillyTavern?.getContext?.()?.extensionSettings?.[constants.EXT_SETTINGS_KEY];
    return normalizeButtons(ext?.toolbarButtons?.[index] ?? (index === 0 ? ext?.buttons : null));
  }

  function saveButtonSettings(buttons, index = 0) {
    if (!Number.isInteger(index) || index < 0 || index >= constants.MAX_TOOLBARS) return;
    const ctx = window.SillyTavern?.getContext?.();
    if (!ctx?.extensionSettings) return;
    const ext = ctx.extensionSettings[constants.EXT_SETTINGS_KEY] ??= {};
    if (!Array.isArray(ext.toolbarButtons)) ext.toolbarButtons = [normalizeButtons(ext.buttons)];
    delete ext.buttons;
    ext.toolbarButtons[index] = normalizeButtons(buttons);
    ctx.saveSettingsDebounced?.();
  }

  function getToolbarCount() { return state.layout.settings.toolbarCount; }

  function normalizeToolbarCount(count) {
    return Number.isInteger(count) ? dependencies.clamp(count, 1, constants.MAX_TOOLBARS) : 1;
  }

  function normalizeBar(bar) {
    return {
      x: Number.isFinite(bar?.x) ? bar.x : null,
      y: Number.isFinite(bar?.y) ? bar.y : null,
      rx: ratio(bar?.rx), ry: ratio(bar?.ry),
      orientation: bar?.orientation === 'horizontal' ? 'horizontal' : constants.DEFAULT_ORIENTATION,
      collapsed: bar?.collapsed === true,
      dragHandle: bar?.dragHandle === true,
    };
  }

  function ratio(value) { return Number.isFinite(value) ? dependencies.clamp(value, 0, 1) : null; }

  function getRangeStep() {
    try {
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return constants.DEFAULT_RANGE_STEP;
      const ext = ctx.extensionSettings[constants.EXT_SETTINGS_KEY];
      if (ext && typeof ext.rangeStep === 'number' && Number.isFinite(ext.rangeStep) && ext.rangeStep >= 1) {
        return Math.round(ext.rangeStep);
      }
    } catch {
      /* ignore */
    }
    return constants.DEFAULT_RANGE_STEP;
  }

  function saveRangeStep(step) {
    try {
      const val = Math.max(1, Math.round(Number(step)));
      if (!Number.isFinite(val)) return;
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return;
      if (!ctx.extensionSettings[constants.EXT_SETTINGS_KEY]) {
        ctx.extensionSettings[constants.EXT_SETTINGS_KEY] = {};
      }
      ctx.extensionSettings[constants.EXT_SETTINGS_KEY].rangeStep = val;
      ctx.saveSettingsDebounced?.();
    } catch {
      /* ignore */
    }
  }

  function getRangeContext() {
    try {
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return constants.DEFAULT_RANGE_CONTEXT;
      const ext = ctx.extensionSettings[constants.EXT_SETTINGS_KEY];
      if (ext && typeof ext.rangeContext === 'number' && Number.isFinite(ext.rangeContext) && ext.rangeContext >= 1) {
        return Math.round(ext.rangeContext);
      }
    } catch {
      /* ignore */
    }
    return constants.DEFAULT_RANGE_CONTEXT;
  }

  function saveRangeContext(val) {
    try {
      const v = Math.max(1, Math.round(Number(val)));
      if (!Number.isFinite(v)) return;
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return;
      if (!ctx.extensionSettings[constants.EXT_SETTINGS_KEY]) {
        ctx.extensionSettings[constants.EXT_SETTINGS_KEY] = {};
      }
      ctx.extensionSettings[constants.EXT_SETTINGS_KEY].rangeContext = v;
      ctx.saveSettingsDebounced?.();
    } catch {
      /* ignore */
    }
  }

  function getRangePagingMode() {
    try {
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return constants.DEFAULT_RANGE_PAGING_MODE;
      const ext = ctx.extensionSettings[constants.EXT_SETTINGS_KEY];
      return ext?.rangePagingMode === 'shift' ? 'shift' : constants.DEFAULT_RANGE_PAGING_MODE;
    } catch {
      return constants.DEFAULT_RANGE_PAGING_MODE;
    }
  }

  function saveRangePagingMode(mode) {
    try {
      const nextMode = mode === 'shift' ? 'shift' : 'expand';
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return;
      if (!ctx.extensionSettings[constants.EXT_SETTINGS_KEY]) {
        ctx.extensionSettings[constants.EXT_SETTINGS_KEY] = {};
      }
      ctx.extensionSettings[constants.EXT_SETTINGS_KEY].rangePagingMode = nextMode;
      ctx.saveSettingsDebounced?.();
    } catch {
      /* ignore */
    }
  }

  function loadFavoritesPreviewMode() {
    try {
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return constants.FAVORITES_PREVIEW_MODES.SWIPE_DEFAULT;
      const ext = ctx.extensionSettings[constants.EXT_SETTINGS_KEY];
      return dependencies.normalizeFavoritePreviewMode(ext?.favoritesPreviewMode);
    } catch {
      return constants.FAVORITES_PREVIEW_MODES.SWIPE_DEFAULT;
    }
  }

  function saveFavoritesPreviewMode(mode) {
    try {
      const nextMode = dependencies.normalizeFavoritePreviewMode(mode);
      const ctx = window.SillyTavern?.getContext?.();
      if (!ctx?.extensionSettings) return;
      if (!ctx.extensionSettings[constants.EXT_SETTINGS_KEY]) {
        ctx.extensionSettings[constants.EXT_SETTINGS_KEY] = {};
      }
      ctx.extensionSettings[constants.EXT_SETTINGS_KEY].favoritesPreviewMode = nextMode;
      ctx.saveSettingsDebounced?.();
    } catch {
      /* ignore */
    }
  }

  function getOutlinePageSize() {
    const value = window.SillyTavern?.getContext?.()?.extensionSettings?.[constants.EXT_SETTINGS_KEY]?.outlinePageSize;
    return constants.OUTLINE_PAGE_SIZES.includes(value) ? value : constants.DEFAULT_OUTLINE_PAGE_SIZE;
  }

  function saveOutlinePageSize(size) {
    const ctx = window.SillyTavern?.getContext?.();
    if (!ctx?.extensionSettings || !constants.OUTLINE_PAGE_SIZES.includes(size)) return;
    ctx.extensionSettings[constants.EXT_SETTINGS_KEY] ??= {};
    ctx.extensionSettings[constants.EXT_SETTINGS_KEY].outlinePageSize = size;
    ctx.saveSettingsDebounced?.();
  }

  // Small enumerated extension settings (per account): themes and the quick entry placement.
  function readChoice(key, choices, fallback) {
    const value = window.SillyTavern?.getContext?.()?.extensionSettings?.[constants.EXT_SETTINGS_KEY]?.[key];
    return choices.includes(value) ? value : fallback;
  }

  function writeChoice(key, choices, value) {
    const ctx = window.SillyTavern?.getContext?.();
    if (!ctx?.extensionSettings || !choices.includes(value)) return;
    ctx.extensionSettings[constants.EXT_SETTINGS_KEY] ??= {};
    ctx.extensionSettings[constants.EXT_SETTINGS_KEY][key] = value;
    ctx.saveSettingsDebounced?.();
  }

  const placementIds = constants.TOOLBAR_ENTRY_PLACEMENTS.map(([id]) => id);
  function getToolbarTheme() { return readChoice('toolbarTheme', constants.THEMES, constants.DEFAULT_THEME); }
  function saveToolbarTheme(theme) { writeChoice('toolbarTheme', constants.THEMES, theme); }
  function getOutlineTheme() { return readChoice('outlineTheme', constants.THEMES, constants.DEFAULT_THEME); }
  function saveOutlineTheme(theme) { writeChoice('outlineTheme', constants.THEMES, theme); }
  function getToolbarEntryPlacement() { return readChoice('toolbarEntryPlacement', placementIds, constants.DEFAULT_TOOLBAR_ENTRY_PLACEMENT); }
  function saveToolbarEntryPlacement(placement) { writeChoice('toolbarEntryPlacement', placementIds, placement); }

  function formatRangePagingModeLabel(mode = getRangePagingMode()) {
    return mode === 'shift' ? '平移' : '扩展';
  }

  function loadSettings() {
    let parsed = {};
    try {
      parsed = JSON.parse(localStorage.getItem(constants.STORAGE_KEY)) ?? {};
    } catch { /* Storage unavailable or invalid: start with device defaults. */ }
    // Old single-toolbar settings stored position/orientation at the top level.
    const storedBars = Array.isArray(parsed.bars) ? parsed.bars : [parsed];
    const bars = Array.from({ length: constants.MAX_TOOLBARS }, (_, i) => normalizeBar(storedBars[i]));
    const scale = normalizeRootScale(parsed.scale);
    const favPanelX = typeof parsed.favPanelX === 'number' && Number.isFinite(parsed.favPanelX) ? parsed.favPanelX : null;
    const favPanelY = typeof parsed.favPanelY === 'number' && Number.isFinite(parsed.favPanelY) ? parsed.favPanelY : null;
    const favPanelRx = typeof parsed.favPanelRx === 'number' && Number.isFinite(parsed.favPanelRx) ? dependencies.clamp(parsed.favPanelRx, 0, 1) : null;
    const favPanelRy = typeof parsed.favPanelRy === 'number' && Number.isFinite(parsed.favPanelRy) ? dependencies.clamp(parsed.favPanelRy, 0, 1) : null;
    const favPanelCustom = typeof parsed.favPanelCustom === 'boolean' ? parsed.favPanelCustom : constants.DEFAULT_SETTINGS.favPanelCustom;
    const favPanelW = typeof parsed.favPanelW === 'number' && Number.isFinite(parsed.favPanelW)
      ? dependencies.clamp(parsed.favPanelW, constants.FAV_PANEL_MIN_W, constants.FAV_PANEL_MAX_W) : null;
    const favPanelH = typeof parsed.favPanelH === 'number' && Number.isFinite(parsed.favPanelH)
      ? dependencies.clamp(parsed.favPanelH, constants.FAV_PANEL_MIN_H, constants.FAV_PANEL_MAX_H) : null;

    const size = (value, min) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.round(value)) : null;
    // `outlineSide` (left/right toggle) was replaced by a freely positioned panel.
    return {
      ...constants.DEFAULT_SETTINGS,
      bars,
      toolbarCount: normalizeToolbarCount(parsed.toolbarCount),
      scale,
      favPanelX,
      favPanelY,
      favPanelRx,
      favPanelRy,
      favPanelCustom,
      favPanelW,
      favPanelH,
      outlineRx: ratio(parsed.outlineRx) ?? (parsed.outlineSide === 'right' ? 1 : null),
      outlineRy: ratio(parsed.outlineRy),
      outlineW: size(parsed.outlineW, constants.OUTLINE_MIN_W),
      outlineH: size(parsed.outlineH, constants.OUTLINE_MIN_H),
    };
  }

  function saveSettings() {
    try {
      localStorage.setItem(constants.STORAGE_KEY, JSON.stringify(state.layout.settings));
    } catch {
      /* ignore */
    }
  }

  function normalizeRootScale(value) {
    const scale = Number(value);
    if (!Number.isFinite(scale)) return constants.DEFAULT_SCALE;
    return dependencies.clamp(scale, constants.MIN_SCALE, constants.MAX_SCALE);
  }

  function getRootScalePercent(value = state.layout.settings.scale) {
    return Math.round(normalizeRootScale(value) * 100);
  }

  function formatRootScalePercent(value = state.layout.settings.scale) {
    return `${getRootScalePercent(value)}%`;
  }

  function getRootScaleSliderProgress(value = state.layout.settings.scale) {
    const percent = getRootScalePercent(value);
    return dependencies.clamp(((percent - constants.MIN_SCALE * 100) / ((constants.MAX_SCALE - constants.MIN_SCALE) * 100)) * 100, 0, 100);
  }

  function loadHiddenBars() {
    const ext = window.SillyTavern?.getContext?.()?.extensionSettings?.[constants.EXT_SETTINGS_KEY];
    return Array.from({ length: constants.MAX_TOOLBARS }, (_, i) =>
      Array.isArray(ext?.hiddenBars) ? ext.hiddenBars[i] === true : ext?.globalHidden === true);
  }

  function saveHiddenBars() {
    const ctx = window.SillyTavern?.getContext?.();
    if (!ctx?.extensionSettings) return;
    const ext = ctx.extensionSettings[constants.EXT_SETTINGS_KEY] ??= {};
    ext.hiddenBars = [...state.layout.hiddenBars];
    delete ext.globalHidden;
    ctx.saveSettingsDebounced?.();
  }

  return { getButtonSettings, getDefaultButtonSettings, saveButtonSettings, getRangeStep, saveRangeStep, getRangeContext, saveRangeContext, getRangePagingMode, saveRangePagingMode, loadFavoritesPreviewMode, saveFavoritesPreviewMode, getOutlinePageSize, saveOutlinePageSize, getToolbarTheme, saveToolbarTheme, getOutlineTheme, saveOutlineTheme, getToolbarEntryPlacement, saveToolbarEntryPlacement, formatRangePagingModeLabel, getToolbarCount, normalizeToolbarCount, loadSettings, saveSettings, normalizeRootScale, getRootScalePercent, formatRootScalePercent, getRootScaleSliderProgress, loadHiddenBars, saveHiddenBars };
}
