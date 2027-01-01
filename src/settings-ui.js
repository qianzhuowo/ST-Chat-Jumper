import { quickEditHighlightEnabled } from './editing.js';
import { navigationRenderEnabled } from './render-message.js';
import { mountButtonDiscovery } from './picked-buttons.js';
import { resolveQr } from './quick-replies.js';
import { mountScriptButtons } from './script-buttons.js';
import { RADIAL_CONFIG_VERSION } from './radial-config.js';
import { mountToolbarEditor } from './toolbar-editor.js';
import * as constants from './constants.js';
import { isProviderButton } from './provider-buttons.js';
import { findCatalogAction } from './action-catalog.js';

// Explicit cross-feature service contract; linked once by application.js.
export const requiredServices = [
  "getHostContext", "getReadingMessage",
  "createToolbarPreview",
  "formatRootScalePercent",
  "mountRadialSettings", "mountSelectionSettings", "refreshSelectionActions",
  "cancelRadial",
  "getButtonSettings",
  "getChatContainer",
  "getRangeContext",
  "getRangePagingMode",
  "getRangeStep",
  "getRootScalePercent",
  "getToolbarCount",
  "getToolbarEntryPlacement",
  "getToolbarTheme",
  "isShortcutActionAvailable", "listShortcutActions",
  "log",
  "refreshButtonLayout",
  "saveButtonSettings",
  "saveRangeContext",
  "saveRangePagingMode",
  "saveRangeStep",
  "setRootScale",
  "setToolbarCount",
  "setToolbarEntryPlacement",
  "setToolbarTheme",
  "syncScaleControls",
  "toggleToolbarVisibility",
  "updateToolbar"
];

export function createFeature({ state, dependencies }) {
  // A button whose action drives another extension can only be enabled while it is available.
  function isButtonAvailable(btnId) {
    return !findCatalogAction(btnId)?.requires || dependencies.isShortcutActionAvailable({ type: 'plugin', id: btnId });
  }

  function getButtonLabel(btnId) {
    const def = constants.CONFIGURABLE_BUTTONS.find(b => b.id === btnId);
    return def ? def.label : btnId;
  }

  const PANEL_ID = 'stcj-settings-panel';
  let activePage = 'triggers', showPage, stopPicking, refreshEditors, selectionEditor;

  function updateSelectionRefs(transform) { selectionEditor?.updateRefs(transform); }

  function refreshActionProviders() {
    dependencies.refreshButtonLayout();
    dependencies.refreshSelectionActions();
    refreshEditors?.();
  }

  function mountSettingsPanel() {
    // 防重复
    if (document.getElementById(PANEL_ID)) return;

    const container = document.getElementById('extensions_settings2');
    if (!container) {
      if (!state.lifecycle.settingsMountObserver && window.MutationObserver) {
        state.lifecycle.settingsMountObserver = new MutationObserver(() => {
          if (!document.getElementById('extensions_settings2')) return;
          if (state.host.hostFlashSuppressTimer) {
            clearTimeout(state.host.hostFlashSuppressTimer);
            state.host.hostFlashSuppressTimer = null;
          }
          dependencies.getChatContainer()?.classList.remove('stcj-suppress-host-flash');
          state.lifecycle.settingsMountObserver?.disconnect();
          state.lifecycle.settingsMountObserver = null;
          mountSettingsPanel();
        });
        state.lifecycle.settingsMountObserver.observe(document.body, { childList: true, subtree: true });
      }
      dependencies.log('未找到 #extensions_settings2，等待设置容器出现');
      return;
    }
    state.lifecycle.settingsMountObserver?.disconnect();
    state.lifecycle.settingsMountObserver = null;

    const entry = document.createElement('button');
    entry.id = PANEL_ID; entry.type = 'button'; entry.className = 'stcj-settings-launcher stcj-ext-settings';
    entry.innerHTML = '<span class="stcj-launcher-mark" aria-hidden="true">◉</span><span class="stcj-launcher-copy"><strong>ST Chat Jumper</strong><small>手势轮盘 · 悬浮导航 · 收藏</small></span><span class="stcj-launcher-arrow" aria-hidden="true">›</span>';
    entry.setAttribute('aria-label', 'ST Chat Jumper，打开设置');
    entry.setAttribute('aria-haspopup', 'dialog');
    entry.addEventListener('click', openSettingsWindow);
    container.append(entry);
    dependencies.log('设置面板入口已挂载到 #extensions_settings2');
  }

  // Do not construct a dialog, load user files or create preview nodes at extension startup.
  function buildSettingsWindow() {
    const html = `
      <dialog id="stcj-settings-window" data-stcj-settings data-sidebar-collapsed="false" class="stcj-settings-window" aria-labelledby="stcj-settings-title">
        <div class="stcj-settings-window-header">
          <div class="stcj-settings-brand">
            <button type="button" id="stcj-sidebar-toggle" class="stcj-sidebar-toggle" aria-expanded="true" aria-controls="stcj-settings-sidebar" aria-label="收起侧边导航" title="收起侧边导航">☰</button>
            <span class="stcj-brand-glyph" aria-hidden="true">◉</span>
            <div>
              <h2 id="stcj-settings-title">Chat Jumper</h2>
              <small id="stcj-section-name"></small>
            </div>
          </div>
          <div class="stcj-settings-header-tools">
            <button type="button" id="stcj-settings-close" aria-label="关闭设置" title="关闭设置 (Esc)">×</button>
          </div>
        </div>
        <div class="stcj-settings-workspace">
          <div class="stcj-nav-shade" aria-hidden="true"></div>
          <aside id="stcj-settings-sidebar" class="stcj-settings-sidebar">
            <nav class="stcj-settings-nav" role="tablist" aria-label="设置分区">
              <span aria-hidden="true" class="stcj-nav-group">操作设置</span>
              <button type="button" role="tab" data-settings-page="triggers" aria-label="触发与安全" title="触发与安全"><span aria-hidden="true">◎</span><b>触发与安全</b></button>
              <button type="button" role="tab" data-settings-page="actions" aria-label="扇区与动作" title="扇区与动作"><span aria-hidden="true">▤</span><b>扇区与动作</b></button>
              <button type="button" role="tab" data-settings-page="toolbar" aria-label="悬浮条与导航" title="悬浮条与导航"><span aria-hidden="true">↕</span><b>悬浮条与导航</b></button>
              <button type="button" role="tab" data-settings-page="selection" aria-label="选区工具栏" title="选区工具栏"><span aria-hidden="true">❝</span><b>选区工具栏</b></button>
              <span aria-hidden="true" class="stcj-nav-group">个性化</span>
              <button type="button" role="tab" data-settings-page="preferences" aria-label="通用偏好" title="通用偏好"><span aria-hidden="true">⚙</span><b>通用偏好</b></button>
              <button type="button" role="tab" data-settings-page="appearance" aria-label="外观与形态" title="外观与形态"><span aria-hidden="true">◌</span><b>外观与形态</b></button>
              <button type="button" role="tab" data-settings-page="schemes" aria-label="方案与备份" title="方案与备份"><span aria-hidden="true">▦</span><b>方案与备份</b></button>
              <span aria-hidden="true" class="stcj-nav-group">帮助</span>
              <button type="button" role="tab" data-settings-page="about" aria-label="关于与致谢" title="关于与致谢"><span aria-hidden="true">ⓘ</span><b>关于与致谢</b></button>
            </nav>
            <div class="stcj-sidebar-footer">
              <div class="stcj-sidebar-theme-box" role="group" aria-label="窗口主题快捷切换">
                <button type="button" data-panel-theme-btn="host" title="跟随酒馆主题">跟随</button>
                <button type="button" data-panel-theme-btn="light" title="博物馆暖白主题">浅色</button>
                <button type="button" data-panel-theme-btn="dark" title="现代深色主题">深色</button>
              </div>
              <div class="stcj-sidebar-meta">
                <span class="stcj-version-pill">轮盘 v${RADIAL_CONFIG_VERSION}</span>
                <small>ST / TT 双端兼容</small>
              </div>
            </div>
          </aside>
          <div class="stcj-settings-window-body">
            <section class="stcj-settings-page" data-stcj-page="toolbar" id="stcj-page-toolbar" hidden></section>
            <section class="stcj-settings-page" data-stcj-page="selection" id="stcj-page-selection" hidden></section>
            <section class="stcj-settings-page" data-stcj-page="preferences" id="stcj-page-preferences" hidden>
              <h2>通用偏好</h2>
              <div class="stcj-config-card">
                <h3>编辑反馈</h3>
                <label class="stcj-setting-row">
                  <span class="stcj-setting-copy"><span>快速编辑后高亮改动</span><small>从悬浮条、轮盘或选区工具栏快速编辑并保存后，短暂标出改动位置。</small></span>
                  <span class="stcj-setting-control"><input type="checkbox" id="stcj-quick-edit-highlight"></span>
                </label>
              </div>
            </section>
            <div id="stcj-radial-settings-mount"></div>
          </div>
        </div>
        <footer class="stcj-settings-footer">
          <p id="stcj-settings-save-state" role="status">自动保存 · 轮盘 v${RADIAL_CONFIG_VERSION}</p>
          <div class="stcj-footer-badges">
            <span class="stcj-footer-kbd" aria-hidden="true">方向键切页 · Esc 关闭</span>
            <span>ST / TT</span>
          </div>
        </footer>
      </dialog>
    `;

    document.body.insertAdjacentHTML('beforeend', html);
    const dialog = document.getElementById('stcj-settings-window');
    // The host closes unpinned drawers (e.g. the extensions panel) on any html mousedown/touchstart
    // outside them. This dialog belongs to that panel, so its presses must not reach that handler.
    // Plugin-wide pointer listeners run in the capture phase and are unaffected.
    for (const type of ['mousedown', 'touchstart']) dialog.addEventListener(type, e => e.stopPropagation(), { passive: true });
    document.getElementById('stcj-settings-close').addEventListener('click', closeSettingsWindow);
    const sidebarToggle = document.getElementById('stcj-sidebar-toggle');
    const narrow = matchMedia('(max-width:600px)');
    const shade = dialog.querySelector('.stcj-nav-shade');
    const body = dialog.querySelector('.stcj-settings-window-body');
    let desktopCollapsed = false;
    function syncSidebar(drawer = false) {
      const nextCollapsed = narrow.matches ? !drawer : desktopCollapsed;
      dialog.dataset.sidebarCollapsed = String(nextCollapsed);
      body.inert = narrow.matches && drawer;
      sidebarToggle.setAttribute('aria-expanded', String(!nextCollapsed));
      sidebarToggle.setAttribute('aria-label', nextCollapsed ? '展开侧边导航' : '收起侧边导航');
      sidebarToggle.title = sidebarToggle.getAttribute('aria-label');
    }
    function closeDrawer() {
      if (!body.inert) return;
      syncSidebar();
      sidebarToggle.focus({ preventScroll: true });
    }
    const resetSidebar = () => syncSidebar();
    shade.onclick = closeDrawer;
    sidebarToggle.onclick = () => {
      if (!narrow.matches) desktopCollapsed = !desktopCollapsed;
      syncSidebar(!body.inert);
      if (body.inert) dialog.querySelector('[role=tab][aria-selected=true]')?.focus();
    };
    dialog.addEventListener('click', e => { if (e.target === dialog) { const r = dialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSettingsWindow(); } });
    const { activate: showRadialPage, pickIcon, refreshActions, schemeTransfer } = dependencies.mountRadialSettings(dialog.querySelector('#stcj-radial-settings-mount'));
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      narrow.removeEventListener('change', resetSidebar);
      syncSidebar();
      if (dialog.dataset.picking) return;
      showRadialPage(null);
      document.getElementById(PANEL_ID)?.focus({ preventScroll: true });
    });
    const tabs = [...dialog.querySelectorAll('[data-settings-page]')];
    const pages = [...dialog.querySelectorAll('[data-stcj-page]')];
    const toolbar = dialog.querySelector('#stcj-page-toolbar');
    let editor;
    dialog.addEventListener('cancel', event => {
      if (event.target !== dialog) return;
      if (body.inert) { event.preventDefault(); closeDrawer(); return; }
      if (activePage !== 'selection') return;
      event.preventDefault(); closeSettingsWindow();
    });
    refreshEditors = () => {
      if (!dialog.open) return;
      // A provider change invalidates the candidate snapshot, not the binding.
      const picker = dialog.querySelector('.stcj-action-search[open]');
      picker?.close();
      if (activePage === 'toolbar') editor?.refresh();
      if (activePage === 'selection') selectionEditor?.refresh();
      refreshActions();
      if (picker) {
        dialog.querySelector('#stcj-settings-save-state').textContent = '动作列表已更新，请重新选择。';
        dialog.querySelector('[data-stcj-page]:not([hidden]) .stcj-search-launch')?.focus({ preventScroll: true });
      }
    };
    const highlight = dialog.querySelector('#stcj-quick-edit-highlight');
    highlight.onchange = () => {
      const ctx = dependencies.getHostContext();
      const settings = ctx.extensionSettings[constants.EXT_SETTINGS_KEY] ??= {};
      settings.quickEditHighlight = highlight.checked;
      ctx.saveSettingsDebounced();
    };
    function selectPage(id) {
      if (activePage === 'selection' && id !== activePage) {
        return selectionEditor.leave(() => { activatePage(id); tabs.find(t => t.dataset.settingsPage === id).focus(); });
      }
      activatePage(id);
    }
    function activatePage(id) {
      closeDrawer();
      activePage = id;
      dialog.querySelector('#stcj-section-name').textContent = tabs.find(tab => tab.dataset.settingsPage === id).getAttribute('aria-label');
      tabs.forEach(tab => { const selected = tab.dataset.settingsPage === id; tab.classList.toggle('is-active', selected); tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; });
      pages.forEach(page => { page.hidden = page.dataset.stcjPage !== id; });
      showRadialPage(id);
      if (id === 'preferences') highlight.checked = quickEditHighlightEnabled(dependencies.getHostContext());
      if (id === 'selection') {
        selectionEditor ??= dependencies.mountSelectionSettings(dialog.querySelector('#stcj-page-selection'), pickIcon, schemeTransfer);
        void selectionEditor.open();
      }
      if (id === 'toolbar') {
        editor ??= buildToolbarPage(toolbar, pickIcon);
        editor.refresh();
      }
      dialog.querySelector('.stcj-settings-window-body').scrollTop = 0;
    }
    tabs.forEach((tab, index) => { tab.id = 'stcj-tab-' + tab.dataset.settingsPage; tab.setAttribute('aria-controls', 'stcj-page-' + tab.dataset.settingsPage); tab.addEventListener('click', () => { if (tab.dataset.settingsPage !== activePage) selectPage(tab.dataset.settingsPage); else closeDrawer(); }); tab.addEventListener('keydown', event => {
      let next = index;
      if (['ArrowDown', 'ArrowRight'].includes(event.key)) next = (index + 1) % tabs.length;
      else if (['ArrowUp', 'ArrowLeft'].includes(event.key)) next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0; else if (event.key === 'End') next = tabs.length - 1; else return;
      event.preventDefault(); selectPage(tabs[next].dataset.settingsPage); tabs.find(t => t.dataset.settingsPage === activePage).focus();
    }); });
    pages.forEach(page => {
      page.setAttribute('role', 'tabpanel');
      page.setAttribute('aria-labelledby', 'stcj-tab-' + page.dataset.stcjPage);
    });
    showPage = id => {
      narrow.addEventListener('change', resetSidebar);
      syncSidebar();
      selectPage(id);
    };
    return dialog;
  }

  function buildToolbarPage(page, pickIcon) {
    page.innerHTML = `
      <h2>悬浮条与导航</h2>
      <p class="stcj-page-subtitle">最多三条，分别设置方向、拖拽柄和按钮。下方的外观与导航设置对所有悬浮条生效。</p>
      <div class="stcj-bar-editor stcj-config-card"></div>
      <h3>通用设置</h3>
      <div class="stcj-settings-global-toggle">
        <button id="stcj-global-hide-btn" class="menu_button" title="点击一键隐藏 ST Chat Jumper 悬浮跳转条（不影响按钮显隐设置）">
          一键隐藏悬浮条
        </button>
      </div>
      <div class="stcj-config-card stcj-settings-toolbar-look">
        <label class="stcj-setting-row">
          <span class="stcj-setting-copy"><span>悬浮条主题</span><small>夜间为原有深色样式，日间为浅色样式；同时作用于最近收藏面板。</small></span>
          <span class="stcj-setting-control"><select id="stcj-toolbar-theme" aria-label="悬浮条主题">
            <option value="dark">夜间模式</option>
            <option value="light">日间模式</option>
          </select></span>
        </label>
        <label class="stcj-setting-row">
          <span class="stcj-setting-copy"><span>便捷入口位置</span><small>快捷隐藏/显示悬浮条的按钮，作用与“一键隐藏悬浮条”相同。</small></span>
          <span class="stcj-setting-control"><select id="stcj-toolbar-entry-placement" aria-label="便捷入口位置">
            ${constants.TOOLBAR_ENTRY_PLACEMENTS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
          </select></span>
        </label>
      </div>
      <div class="stcj-settings-size">
        <div class="stcj-settings-size-header">
          <div class="stcj-settings-size-copy">
            <span class="stcj-settings-size-title">悬浮条大小</span>
          </div>
          <span id="stcj-size-value">${dependencies.formatRootScalePercent()}</span>
        </div>
        <input id="stcj-size-slider" class="text_pole" type="range" min="${constants.MIN_SCALE * 100}" max="${constants.MAX_SCALE * 100}" step="${constants.SCALE_STEP * 100}" value="${dependencies.getRootScalePercent()}" aria-label="悬浮条缩放比例" />
        <div class="stcj-settings-size-scale" aria-hidden="true">
          <span>50%</span><span>75%</span><span>100%</span><span>125%</span><span>150%</span>
        </div>
      </div>
      <div class="stcj-settings-range-options">
        <div class="stcj-settings-range-options-title">区间/跳转 设置</div>
        <div class="stcj-settings-range-row-inline">
          <div class="stcj-settings-range-cell">
            <label class="stcj-settings-range-label" for="stcj-range-context-input">跳转上下文</label>
            <input id="stcj-range-context-input" class="text_pole stcj-settings-range-input" type="number" min="1" step="1" value="${dependencies.getRangeContext()}" title="输入楼层号跳转时，前后各加载多少层（默认 ${constants.DEFAULT_RANGE_CONTEXT}）" />
          </div>
          <div class="stcj-settings-range-cell">
            <label class="stcj-settings-range-label" for="stcj-range-step-input">翻页步长</label>
            <input id="stcj-range-step-input" class="text_pole stcj-settings-range-input" type="number" min="1" step="1" value="${dependencies.getRangeStep()}" title="区间激活后点击 ◀/▶ 每次平移的楼层数（默认 ${constants.DEFAULT_RANGE_STEP}）" />
          </div>
          <div class="stcj-settings-range-cell stcj-settings-range-mode-cell">
            <span class="stcj-settings-range-label" id="stcj-mode-label">翻页模式</span>
            <div id="stcj-range-mode-toggle" class="stcj-segment" role="group" aria-labelledby="stcj-mode-label">
              <button type="button" data-mode="expand">扩展</button>
              <button type="button" data-mode="shift">平移</button>
            </div>
          </div>
        </div>
        <label class="stcj-navigation-render"><input type="checkbox" id="stcj-navigation-render">跳转和翻页后自动渲染前端界面</label>
        <p class="stcj-settings-note">仅处理落点及相邻的可见楼层，最多 3 楼。可能运行历史 HTML 中的脚本，请仅对可信内容开启。</p>
      </div>
    `;
    const autoRender = page.querySelector('#stcj-navigation-render');
    autoRender.checked = navigationRenderEnabled(dependencies.getHostContext());
    autoRender.onchange = () => {
      const ctx = dependencies.getHostContext();
      const settings = ctx.extensionSettings[constants.EXT_SETTINGS_KEY] ??= {};
      settings.renderOnNavigation = autoRender.checked;
      ctx.saveSettingsDebounced();
    };
    const discovery = mountButtonDiscovery(page, dependencies.getHostContext, dependencies.getReadingMessage, refreshActionProviders);
    stopPicking = discovery.stopPicking;
    const providers = new Map();
    const editor = mountToolbarEditor(page.querySelector('.stcj-bar-editor'), {
      pickIcon, removePicked: discovery.remove,
      getButtonLabel: id => providers.get(id) || getButtonLabel(id), isButtonAvailable,
      getBar: index => state.layout.settings.bars[index],
      getToolbarCount: dependencies.getToolbarCount,
      setToolbarCount: dependencies.setToolbarCount,
      getButtonSettings(index) {
        providers.clear();
        const buttons = dependencies.getButtonSettings(index);
        const saved = new Set(buttons.map(b => b.id));
        for (const action of dependencies.listShortcutActions()) {
          const id = action.type + ':' + action.id;
          if (!isProviderButton(id)) continue;
          providers.set(id, action.type === 'qr' ? action.label : (action.type === 'script' ? '脚本 · ' : '扩展 · ') + action.label);
          if (action.type !== 'qr' && !saved.has(id)) buttons.push({ id, enabled: false, order: buttons.length });
        }
        for (const button of buttons) {
          const { id } = button;
          if (!isProviderButton(id) || providers.has(id)) continue;
          const qr = id.startsWith('qr:') && resolveQr(id.slice(3));
          button.unavailable = !qr;
          providers.set(id, qr?.label || '已失效：' + id);
        }
        return buttons;
      },
      getRootScalePercent: dependencies.getRootScalePercent,
      createToolbarPreview: dependencies.createToolbarPreview,
      updateToolbar: dependencies.updateToolbar,
      persistButtons(buttons, index) {
        dependencies.saveButtonSettings(buttons, index);
        dependencies.refreshButtonLayout();
      },
      status: document.getElementById('stcj-settings-save-state'),
    });

    // 绑定一键隐藏按钮
    const globalHideBtn = document.getElementById('stcj-global-hide-btn');
    if (globalHideBtn) {
      globalHideBtn.addEventListener('click', () => dependencies.toggleToolbarVisibility());
      // 恢复按钮文本（如果之前已经隐藏）
      if (state.layout.globalHidden) {
        globalHideBtn.textContent = '显示悬浮条';
        globalHideBtn.title = '点击恢复 ST Chat Jumper 悬浮跳转条';
      }
    }

    const toolbarThemeSelect = document.getElementById('stcj-toolbar-theme');
    toolbarThemeSelect.value = dependencies.getToolbarTheme();
    toolbarThemeSelect.addEventListener('change', () => {
      dependencies.setToolbarTheme(toolbarThemeSelect.value);
      editor.refresh();
    });
    const entryPlacementSelect = document.getElementById('stcj-toolbar-entry-placement');
    entryPlacementSelect.value = dependencies.getToolbarEntryPlacement();
    entryPlacementSelect.addEventListener('change', () => dependencies.setToolbarEntryPlacement(entryPlacementSelect.value));

    const sizeSlider = document.getElementById('stcj-size-slider');
    const resize = () => {
      const percent = Number(sizeSlider.value);
      if (percent === dependencies.getRootScalePercent()) return;
      dependencies.setRootScale(percent / 100);
      editor.syncScale();
    };
    sizeSlider.addEventListener('input', resize);
    sizeSlider.addEventListener('change', resize);
    dependencies.syncScaleControls();

    // 绑定区间翻页步长输入框
    const rangeStepInput = document.getElementById('stcj-range-step-input');
    if (rangeStepInput) {
      rangeStepInput.addEventListener('change', (e) => {
        const val = Math.max(1, Math.round(Number(e.target.value) || constants.DEFAULT_RANGE_STEP));
        e.target.value = val;
        dependencies.saveRangeStep(val);
      });
    }

    // 绑定跳转上下文输入框
    const rangeContextInput = document.getElementById('stcj-range-context-input');
    if (rangeContextInput) {
      rangeContextInput.addEventListener('change', (e) => {
        const val = Math.max(1, Math.round(Number(e.target.value) || constants.DEFAULT_RANGE_CONTEXT));
        e.target.value = val;
        dependencies.saveRangeContext(val);
      });
    }

    const modes = page.querySelectorAll('#stcj-range-mode-toggle button');
    function showMode(mode) {
      modes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
    }
    showMode(dependencies.getRangePagingMode());
    modes.forEach(button => button.addEventListener('click', () => {
      const mode = button.dataset.mode;
      if (mode === dependencies.getRangePagingMode()) return;
      dependencies.saveRangePagingMode(mode);
      showMode(mode);
    }));

    mountScriptButtons(page, refreshActionProviders);
    return editor;
  }

  function openSettingsWindow() {
    dependencies.cancelRadial();
    const dialog = document.getElementById('stcj-settings-window') || buildSettingsWindow();
    if (dialog.open) return;
    dialog.showModal();
    // Preview measurements depend on the visible dialog's size.
    showPage(activePage);
  }

  function closeSettingsWindow() {
    const dialog = document.getElementById('stcj-settings-window');
    if (!dialog?.open) return;
    if (activePage === 'selection' && !state.lifecycle.instanceDestroyed) return selectionEditor.leave(() => dialog.close());
    stopPicking?.();
    dialog.close();
  }

  return { updateSelectionRefs, refreshActionProviders, openSettingsWindow, closeSettingsWindow, isButtonAvailable, getButtonLabel, mountSettingsPanel };
}
