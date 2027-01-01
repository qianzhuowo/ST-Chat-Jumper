import { resolveQr } from './quick-replies.js';
import { createSectorIcon } from './radial-view.js';
import { isProviderButton, providerRef, buttonGlyph } from './provider-buttons.js';
import * as constants from './constants.js';
import { ACTION_CATALOG, actionIconSvg, formatLiveFloor } from './action-catalog.js';

const floorActions = new Set(ACTION_CATALOG.filter(action => action.floorTarget).map(action => action.id));

// Explicit cross-feature service contract; linked once by application.js.
export const requiredServices = [
  "applyFavoritePanelPosition",
  "applyFavoritePanelSize",
  "attachChatChangeListeners",
  "attachFavoritePanelDrag",
  "attachFavoritePanelResize",
  "attachMessageInvalidationListeners",
  "bindFavoritesPanel",
  "bindRadialLauncher",
  "bindRootOutsideClose",
  "clamp",
  "closeFavPanel",
  "closeFavoritesManager",
  "ensureMessageVisibilityObservers",
  "formatRootScalePercent",
  "getButtonSettings",
  "getCurrentChatId",
  "getCurrentFloor",
  "getRootScalePercent",
  "getRootScaleSliderProgress",
  "getToolbarCount",
  "getToolbarTheme",
  "getSelectionInfo", "handleAction", "executeShortcutAction", "listShortcutActions",
  "installCleanup",
  "installRadialGestures", "refreshSelectionActions",
  "isButtonAvailable",
  "loadFavoritesPreviewMode",
  "loadHiddenBars",
  "log",
  "mountSettingsPanel",
  "normalizeRootScale",
  "normalizeToolbarCount",
  "refreshFavoritesFromMetadata",
  "saveHiddenBars",
  "saveSettings",
  "saveToolbarTheme",
  "setIcon",
  "shouldSuppressButtonAction",
  "startChatWatch",
  "suppressButtonActions",
  "syncToolbarEntry",
  "toastInfo",
  "triggerHapticFeedback",
  "updateFavoritesUI",
  "updateQuickEditButton",
  "updateRangeButtons",
  "watchCurrentFloor"
];

export function createFeature({ state, dependencies }) {
  const getRoot = () => document.getElementById(constants.ROOT_ID);
  const barSettings = bar => state.layout.settings.bars[bar.dataset.barIndex];

  function updateOrientationToggleButton(root) {
    const btn = root.querySelector('.stcj-btn[data-action="toggleOrientation"]');
    if (!btn) return;

    const isHorizontal = barSettings(root).orientation === 'horizontal';
    dependencies.setIcon(btn, isHorizontal ? 'vertical' : 'horizontal');
    btn.title = isHorizontal ? '切换为竖向布局' : '切换为横向布局';
  }

  function updateCollapseToggleButton(root) {
    const btn = root.querySelector('.stcj-btn[data-action="toggleCollapse"]');
    if (!btn) return;

    const collapsed = root.classList.contains('stcj-collapsed');
    dependencies.setIcon(btn, collapsed ? 'plus' : 'minus');
    btn.title = collapsed ? '展开跳转栏' : '收起跳转栏';
  }

  function updatePrevNextButtons(root) {
    const prev = root.querySelector('.stcj-btn[data-action="prev"]');
    const next = root.querySelector('.stcj-btn[data-action="next"]');
    if (!prev || !next) return;

    const isVertical = barSettings(root).orientation === 'vertical';
    dependencies.setIcon(prev, isVertical ? 'chevronUp' : 'chevronLeft');
    dependencies.setIcon(next, isVertical ? 'chevronDown' : 'chevronRight');
  }

  function updateFavPanelToggleButton(root) {
    for (const btn of root.querySelectorAll('[data-action="toggleFavPanel"]')) {
      dependencies.setIcon(btn, state.favorites.favPanelOpen ? 'chevronDown' : 'chevronRight');
      btn.title = state.favorites.favPanelOpen ? '收起最近收藏' : '展开最近收藏';
    }
  }

  function updateOutlineToggleButton(open, root = getRoot()) {
    for (const btn of root?.querySelectorAll('[data-action="toggleOutline"]') || []) {
      btn.classList.toggle('stcj-active', !!open);
      btn.title = open ? '收起楼层大纲' : '楼层大纲：按楼层浏览、跳转与原地预览';
    }
  }

  function renderFloorIndicator(root, floor) {
    const text = formatLiveFloor(floor);
    for (const btn of root.querySelectorAll('[data-action="currentFloor"]')) {
      btn.querySelector('.stcj-floor-value').textContent = text;
      btn.dataset.digits = String(Math.min(text.length, 5));
      btn.title = Number.isInteger(floor?.id)
        ? `当前第 ${floor.id} 楼（共 ${floor.total} 层，最新 #${floor.total - 1}）`
        : '当前楼层：暂无消息';
    }
  }

  function syncFloorIndicator(root) {
    const enabled = root.querySelector('[data-action="currentFloor"]:not(.stcj-settings-hidden)');
    if (!enabled) {
      state.layout.detachFloorIndicator?.();
      state.layout.detachFloorIndicator = null;
    } else if (!state.layout.detachFloorIndicator) {
      state.layout.detachFloorIndicator = dependencies.watchCurrentFloor(floor => renderFloorIndicator(root, floor));
    } else {
      renderFloorIndicator(root, dependencies.getCurrentFloor());
    }
  }

  // Same markup and ordering in the editor and in chat. Only live bars bind actions.
  function createBar(index, preview = false) {
    const bar = document.createElement('div');
    bar.className = 'stcj-bar';
    bar.dataset.barIndex = String(index);
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '悬浮条 ' + (index + 1));
    bar.innerHTML = `
      <div class="stcj-grip" title="按住即可拖动悬浮条" aria-hidden="true"></div>
      <button type="button" class="stcj-btn" data-action="openRadial" title="呼出轮盘（保留选中文字）" aria-label="呼出轮盘">${constants.ICONS.radial}</button>
      <div class="stcj-btn stcj-mini stcj-collapse" data-action="toggleCollapse"></div>
      <div class="stcj-btn" data-action="recent3" title="最近第3楼（跳到头部）">${actionIconSvg('recent3')}</div>
      <div class="stcj-btn" data-action="recent2" title="最近第2楼（跳到头部）">${actionIconSvg('recent2')}</div>
      <div class="stcj-btn" data-action="recent1" title="最近第1楼（跳到头部）">${actionIconSvg('recent1')}</div>
      <div class="stcj-btn" data-action="quickPage" title="快速翻页(右)：点击最新楼层的右翻页按钮">${actionIconSvg('quickPage')}</div>
      <div class="stcj-btn" data-action="quickPageLeft" title="快速翻页(左)：点击最新楼层的左翻页按钮">${actionIconSvg('quickPageLeft')}</div>
      <div class="stcj-btn" data-action="showRange" title="跳转/区间显示（输入楼层号或区间）">${actionIconSvg('showRange')}</div>
      <div class="stcj-range-stack stcj-hidden" aria-hidden="true">
        <div class="stcj-range-chip" aria-live="polite" aria-hidden="true">
          <div class="stcj-btn stcj-mini stcj-range-nav" data-action="rangePrev" title="向前扩展区间">${constants.ICONS.chevronLeft}</div>
          <div class="stcj-range-chip-main" data-action="editRange" title="修改当前区间">
            <span class="stcj-range-chip-label">区间</span>
            <span class="stcj-range-chip-value">-</span>
          </div>
          <div class="stcj-btn stcj-mini stcj-range-nav" data-action="rangeNext" title="向后扩展区间">${constants.ICONS.chevronRight}</div>
        </div>
        <div class="stcj-btn stcj-hidden stcj-range-reset-text" data-action="resetRange" title="恢复默认聊天视图">恢复</div>
      </div>
      <div class="stcj-btn stcj-toggle" data-action="toggleOrientation"></div>
      <div class="stcj-btn" data-action="prev" title="上一楼（跳到头部）"></div>
      <div class="stcj-btn" data-action="next" title="下一楼（跳到头部）"></div>
      <div class="stcj-btn" data-action="currentHead" title="当前楼层：对齐到头部">${actionIconSvg('currentHead')}</div>
      <div class="stcj-btn" data-action="currentTail" title="当前楼层：对齐到尾部">${actionIconSvg('currentTail')}</div>
      <div class="stcj-btn" data-action="quickEdit" title="快速编辑：选中文字可高亮定位；无选中则编辑当前楼层">${actionIconSvg('quickEdit')}</div>
      <div class="stcj-btn" data-action="quickDelete" title="快速删除：选中某楼文字则删除该楼；无选中则删除最新楼层">${actionIconSvg('quickDelete')}</div>
      <div class="stcj-btn stcj-floor-indicator" data-action="currentFloor" title="当前楼层"><span class="stcj-floor-mark" aria-hidden="true">#</span><span class="stcj-floor-value">—</span></div>
      <div class="stcj-btn" data-action="toggleOutline" title="楼层大纲：按楼层浏览、跳转与原地预览">${actionIconSvg('toggleOutline')}</div>
      <div class="stcj-btn" data-action="render" title="渲染选中楼层或屏幕中的前端代码块（仅用于可信内容）">${actionIconSvg('render')}</div>
      <div class="stcj-btn" data-action="swipePreview" title="分支预览：选中某楼文字则打开该楼的 Swipe 预览；无选中则打开当前楼层">${actionIconSvg('swipePreview')}</div>

      <div class="stcj-pin-group">
        <div class="stcj-btn stcj-pin" data-action="togglePin" title="收藏楼层：点选收藏">${actionIconSvg('togglePin')}</div>
        <div class="stcj-btn stcj-favorites-manager" data-action="openFavoritesManager" title="打开收藏管理器">${actionIconSvg('openFavoritesManager')}</div>
        <div class="stcj-btn stcj-pin-arrow" data-action="toggleFavPanel"></div>
      </div>
    `;
    for (const child of bar.children) {
      if (child.dataset.action) child.dataset.buttonId = child.dataset.action;
      if (child.classList.contains('stcj-pin-group')) child.dataset.buttonId = 'pinGroup';
    }
    if (preview) {
      bar.classList.add('stcj-bar-preview');
      applyToolbarTheme(bar);
      updateFavPanelToggleButton(bar);
      bar.querySelector('.stcj-floor-value').textContent = '12';
      bar.querySelector('[data-action="openRadial"]').tabIndex = -1;
    } else {
      bar.title = '长按悬浮条即可拖动位置';
      bindButtons(bar, index);
    }
    return bar;
  }

  function createToolbarPreview(index) {
    const bar = createBar(index, true);
    applyBarLayout(bar, true);
    return bar;
  }

  function applyBarLayout(bar, preview = false) {
    const settings = barSettings(bar);
    const buttons = dependencies.getButtonSettings(Number(bar.dataset.barIndex));
    const byId = new Map(buttons.map(button => [button.id, button]));
    for (const old of bar.querySelectorAll('.stcj-provider')) old.remove();
    const configured = buttons.filter(b => isProviderButton(b.id));
    if (configured.length) {
      const actions = new Map(dependencies.listShortcutActions().map(a => [a.type + ':' + a.id, a]));
      for (const { id } of configured) {
        const action = actions.get(id) || (id.startsWith('qr:') ? resolveQr(id.slice(3)) : null);
        const node = document.createElement('div');
        node.className = 'stcj-btn stcj-provider';
        node.dataset.buttonId = node.dataset.action = id;
        node.title = action?.label || '已失效：' + id;
        node.append(buttonGlyph(action));
        bar.append(node);
      }
    }
    const horizontal = settings.orientation === 'horizontal';
    // Never strand a collapsed toolbar when its expand button has been disabled.
    const collapsed = settings.collapsed && !preview && byId.get('toggleCollapse').enabled;
    bar.classList.toggle('stcj-horizontal', horizontal);
    bar.classList.toggle('stcj-vertical', !horizontal);
    bar.classList.toggle('stcj-collapsed', collapsed);
    bar.querySelector('.stcj-grip').hidden = !settings.dragHandle;
    for (const el of bar.querySelectorAll('[data-button-id], .stcj-range-stack')) {
      const item = byId.get(el.dataset.buttonId || 'showRange');
      if (el.dataset.buttonId) {
        const face = item.id === 'pinGroup' ? el.querySelector('.stcj-pin') : el;
        face.querySelector('.stcj-bar-override')?.remove();
        const custom = item.iconId && createSectorIcon(item);
        if (custom) {
          custom.classList.add('stcj-bar-override');
          face.prepend(custom);
        }
      }
      el.style.order = String(item.order * 2 + (el.dataset.buttonId ? 0 : 1));
      el.classList.toggle('stcj-settings-hidden', !item.enabled || !dependencies.isButtonAvailable(item.id));
    }
    updateOrientationToggleButton(bar);
    updateCollapseToggleButton(bar);
    updatePrevNextButtons(bar);
  }

  function getBounds(bar) {
    const rect = bar.getBoundingClientRect();
    return { x: Math.max(0, window.innerWidth - rect.width), y: Math.max(0, window.innerHeight - rect.height) };
  }

  function moveBar(bar, bounds, x, y, persist = false) {
    const left = dependencies.clamp(x, 0, bounds.x);
    const top = dependencies.clamp(y, 0, bounds.y);
    bar.style.left = left + 'px';
    bar.style.top = top + 'px';
    if (!persist) return;
    const layout = barSettings(bar);
    layout.x = Math.round(left);
    layout.y = Math.round(top);
    // A temporarily full-width bar must not lose its anchor on rotation.
    if (bounds.x > 0) layout.rx = left / bounds.x;
    if (bounds.y > 0) layout.ry = top / bounds.y;
    dependencies.saveSettings();
  }

  function positionBars(root) {
    if (state.layout.globalHidden) return;
    const bars = [...root.querySelectorAll('.stcj-bar:not([hidden])')];
    const bounds = bars.map(getBounds);
    bars.forEach((bar, i) => {
      const index = Number(bar.dataset.barIndex);
      const { x, y, rx, ry } = barSettings(bar);
      const box = bounds[i];
      const left = rx !== null ? rx * box.x : x ?? [box.x - 12, 12, box.x * .5][index];
      const top = ry !== null ? ry * box.y : y ?? (index === 2 ? 12 : window.innerHeight * .35);
      moveBar(bar, box, left, top, (rx === null && box.x > 0) || (ry === null && box.y > 0));
    });
    dependencies.applyFavoritePanelPosition(root);
  }

  function scheduleRepositionOnResize(root) {
    if (state.layout.resizeRaf !== null) return;
    state.layout.resizeRaf = requestAnimationFrame(() => {
      state.layout.resizeRaf = null;
      if (root.isConnected) positionBars(root);
    });
  }

  function refreshButtonLayout() {
    const root = getRoot();
    if (!root) return;
    const count = dependencies.getToolbarCount();
    const bars = [...root.querySelectorAll('.stcj-bar')];
    const panel = root.querySelector('.stcj-fav-panel');
    for (let index = 0; index < count; index++) {
      const bar = bars[index] || createBar(index);
      if (!bars[index]) root.appendChild(bar);
      applyBarLayout(bar);
    }
    for (const bar of bars.slice(count)) {
      if (bar.contains(panel)) dependencies.closeFavPanel();
      bar.remove();
    }
    if (panel.parentElement === root || !root.contains(panel)) root.querySelector('.stcj-bar').appendChild(panel);
    if (bars.length !== count) {
      syncVisibility(root);
      dependencies.updateFavoritesUI(root);
      dependencies.updateRangeButtons(root);
      dependencies.updateQuickEditButton(root);
      updateOutlineToggleButton(!!document.querySelector('.stcj-outline'), root);
    }
    syncFloorIndicator(root);
    positionBars(root);
  }

  function setToolbarCount(count) {
    state.layout.settings.toolbarCount = dependencies.normalizeToolbarCount(count);
    dependencies.saveSettings();
    refreshButtonLayout();
  }

  function updateToolbar(index, patch) {
    const root = getRoot();
    const { bars, toolbarCount } = state.layout.settings;
    for (let i = 0; i < toolbarCount; i++) {
      if (index !== 'all' && index !== i) continue;
      const settings = bars[i];
      const changes = typeof patch === 'function' ? patch(settings) : patch;
      if (['vertical', 'horizontal'].includes(changes.orientation)) settings.orientation = changes.orientation;
      if (typeof changes.dragHandle === 'boolean') settings.dragHandle = changes.dragHandle;
      if (typeof changes.collapsed === 'boolean') settings.collapsed = changes.collapsed;
      const bar = root?.querySelector('[data-bar-index="' + i + '"]');
      if (!bar) continue;
      applyBarLayout(bar);
      if (bar.classList.contains('stcj-collapsed') && bar.querySelector('.stcj-fav-panel')) {
        dependencies.closeFavPanel();
        dependencies.closeFavoritesManager();
      }
    }
    dependencies.saveSettings();
    if (root) positionBars(root);
  }

  function toggleOrientation(index = 0) {
    updateToolbar(index, bar => ({ orientation: bar.orientation === 'horizontal' ? 'vertical' : 'horizontal' }));
    const horizontal = state.layout.settings.bars[index]?.orientation === 'horizontal';
    dependencies.toastInfo(index === 'all' ? '已分别切换所有悬浮条的方向' : '第 ' + (index + 1) + ' 条已切换为' + (horizontal ? '横向' : '竖向'));
  }

  function toggleCollapse(index = 0) {
    updateToolbar(index, bar => ({ collapsed: !bar.collapsed }));
  }

  function syncScaleControls() {
    const slider = document.getElementById('stcj-size-slider');
    if (slider) {
      slider.value = String(dependencies.getRootScalePercent());
      slider.style.setProperty('--stcj-slider-progress', `${dependencies.getRootScaleSliderProgress()}%`);
    }

    const valueEl = document.getElementById('stcj-size-value');
    if (valueEl) valueEl.textContent = dependencies.formatRootScalePercent();
  }

  function setRootScale(scale) {
    const nextScale = dependencies.normalizeRootScale(scale);
    if (state.layout.settings.scale === nextScale) {
      syncScaleControls();
      return;
    }

    state.layout.settings.scale = nextScale;
    dependencies.saveSettings();
    syncScaleControls();

    const root = document.getElementById(constants.ROOT_ID);
    if (!root) return;

    root.style.setProperty('--stcj-scale', String(nextScale));
    scheduleRepositionOnResize(root);
  }

  function toggleToolbarVisibility(index = 'all') {
    const { hiddenBars, globalHidden } = state.layout;
    if (index === 'all') hiddenBars.fill(!globalHidden);
    else hiddenBars[index] = !hiddenBars[index];
    dependencies.saveHiddenBars();
    const root = getRoot();
    if (root) {
      syncVisibility(root);
      positionBars(root);
    }
    if (state.layout.globalHidden) {
      dependencies.toastInfo('ST Chat Jumper 悬浮条已隐藏，可在扩展设置或便捷按钮中恢复');
    }
  }

  function syncVisibility(root) {
    for (const bar of root.querySelectorAll('.stcj-bar')) {
      bar.hidden = state.layout.hiddenBars[bar.dataset.barIndex];
      if (bar.hidden && bar.querySelector('.stcj-fav-panel')) dependencies.closeFavPanel();
    }
    dependencies.syncToolbarEntry();

    // 更新设置面板中的按钮文本
    const btn = document.getElementById('stcj-global-hide-btn');
    if (btn) {
      btn.textContent = state.layout.globalHidden ? '显示悬浮条' : '一键隐藏悬浮条';
      btn.title = state.layout.globalHidden
        ? '点击恢复 ST Chat Jumper 悬浮跳转条'
        : '点击一键隐藏 ST Chat Jumper 悬浮跳转条（不影响按钮显隐设置）';
    }
  }

  // The theme class also covers the recent-favorites panel, which lives inside the root.
  function applyToolbarTheme(root = document.getElementById(constants.ROOT_ID)) {
    root?.classList.toggle('stcj-theme-light', dependencies.getToolbarTheme() === 'light');
  }

  function setToolbarTheme(theme) {
    dependencies.saveToolbarTheme(theme);
    applyToolbarTheme();
  }

  // One pointer session for the whole group. Only the grip skips the delay.
  function attachDrag(root) {
    let press = null;
    function start() {
      state.layout.isDragging = true;
      dependencies.suppressButtonActions();
      press.bar.classList.remove('stcj-drag-arming');
      press.bar.classList.add('stcj-dragging');
      press.bounds = getBounds(press.bar);
    }
    root.addEventListener('contextmenu', e => e.preventDefault());
    // A pointerup action can replace the touched SVG or move its whole bar before
    // touchend. Cancel the compatibility click while the original target is still attached.
    root.addEventListener('touchstart', e => {
      if (e.cancelable && !e.target.closest('.stcj-fav-panel')) e.preventDefault();
    }, { passive: false });
    root.addEventListener('pointerdown', e => {
      if (press || e.button !== 0 || !e.isPrimary) return;
      const bar = e.target.closest('.stcj-bar');
      if (!bar || e.target.closest('.stcj-fav-panel, [data-action="openRadial"]')) return;
      state.layout.suppressButtonActionUntil = 0;
      press = { bar, id: e.pointerId, x: e.clientX, y: e.clientY,
        left: parseFloat(bar.style.left), top: parseFloat(bar.style.top) };
      const grip = e.target.closest('.stcj-grip');
      const target = grip || e.target.closest('[data-action]') || bar;
      if (e.isTrusted) target.setPointerCapture(e.pointerId);
      if (grip) {
        e.preventDefault();
        start();
      } else {
        bar.classList.add('stcj-drag-arming');
        press.timer = setTimeout(() => {
          start();
          dependencies.triggerHapticFeedback();
        }, 320);
      }
    });
    root.addEventListener('pointermove', e => {
      if (press?.id !== e.pointerId) return;
      const dx = e.clientX - press.x, dy = e.clientY - press.y;
      if (state.layout.isDragging) {
        e.preventDefault();
        moveBar(press.bar, press.bounds, press.left + dx, press.top + dy);
      } else if (Math.hypot(dx, dy) > 6) {
        clearTimeout(press.timer);
        press.bar.classList.remove('stcj-drag-arming');
      }
    });
    function finish(e) {
      if (!press || (e && press.id !== e.pointerId)) return;
      const { bar, timer } = press;
      press = null;
      clearTimeout(timer);
      bar.classList.remove('stcj-drag-arming', 'stcj-dragging');
      if (!state.layout.isDragging) return;
      state.layout.isDragging = false;
      dependencies.suppressButtonActions();
      if (e && bar.isConnected) {
        moveBar(bar, getBounds(bar), parseFloat(bar.style.left), parseFloat(bar.style.top), true);
        dependencies.applyFavoritePanelPosition(root);
      }
    }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(name, finish);
    return finish;
  }

  function bindButtons(root, index) {
    let pressedSelection;
    root.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      pressedSelection = null;
      const id = e.target.closest('[data-action]')?.dataset.action;
      if (floorActions.has(id) || id?.startsWith('script:') || id?.startsWith('external:dom:')) {
        pressedSelection = dependencies.getSelectionInfo();
        e.preventDefault();
      }
    });
    dependencies.bindRadialLauncher(root.querySelector('[data-action="openRadial"]'));
    root.addEventListener('pointercancel', () => { pressedSelection = null; });
    root.addEventListener('pointerup', async (e) => {
      const selection = pressedSelection;
      if (e.isPrimary) pressedSelection = null;
      const btn = e.target.closest('.stcj-btn, .stcj-range-chip-main[data-action]');
      if (!btn || btn.dataset.action === 'openRadial') return;
      // 如果刚刚拖拽，则不触发按钮动作
      if (!e.isPrimary || e.button !== 0 || state.layout.isDragging || dependencies.shouldSuppressButtonAction()) return;
      if (btn.classList.contains('stcj-disabled')) return;

      const rect = btn.getBoundingClientRect();
      const isPointerInside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (!isPointerInside) return;

      const action = btn.getAttribute('data-action');
      if (!action) return;

      if (floorActions.has(action) && action !== 'togglePin') await dependencies.executeShortcutAction({ type: 'plugin', id: action }, selection, btn);
      else if (isProviderButton(action)) await dependencies.executeShortcutAction(providerRef(action), selection, btn);
      else await dependencies.handleAction(action, { index });
    });
  }

  function buildUI() {
    if (document.getElementById(constants.ROOT_ID)) return;

    const root = document.createElement('div');
    root.id = constants.ROOT_ID;
    root.className = 'stcj-root';
    root.innerHTML = `
      <div class="stcj-fav-panel" aria-hidden="true">
        <div class="stcj-fav-header">
          <div class="stcj-fav-title">${constants.ICONS.pin} 最近收藏</div>
          <div class="stcj-fav-close" title="关闭">${constants.ICONS.close}</div>
        </div>
        <div class="stcj-fav-hint"></div>
        <div class="stcj-fav-list"></div>
        <div class="stcj-fav-resize" title="拖动调整大小" aria-hidden="true"></div>
      </div>
    `;

    document.body.appendChild(root);

    // 尽早绑定聊天事件和轻量兜底，避免收藏初始化异常阻断后续刷新链路。
    state.lifecycle.detachChatListeners = dependencies.attachChatChangeListeners();
    const detachMessageInvalidation = dependencies.attachMessageInvalidationListeners();
    dependencies.startChatWatch();

    state.layout.hiddenBars = dependencies.loadHiddenBars();
    state.favorites.favoritesPreviewMode = dependencies.loadFavoritesPreviewMode();
    root.style.setProperty('--stcj-scale', String(state.layout.settings.scale));
    applyToolbarTheme(root);
    try {
      dependencies.refreshFavoritesFromMetadata();
      console.log('[STCJ] favorites-read', {
        source: 'initial',
        chatId: dependencies.getCurrentChatId(),
        count: state.favorites.favoriteItems.length,
      });
    } catch (error) {
      console.error('[STCJ] favorites-read', {
        source: 'initial',
        chatId: dependencies.getCurrentChatId(),
        error,
      });
    }
    refreshButtonLayout();
    const finishDrag = attachDrag(root);
    dependencies.bindFavoritesPanel(root);
    dependencies.attachFavoritePanelDrag(root);
    dependencies.attachFavoritePanelResize(root);
    dependencies.applyFavoritePanelSize(root);
    state.lifecycle.detachOutsideClose = dependencies.bindRootOutsideClose(root);

    // 可见楼层观察器单独初始化；聊天监听已在收藏初始化前绑定。
    dependencies.ensureMessageVisibilityObservers();

    // 窗口尺寸变化时，保持相对位置（并保证不跑出屏幕）
    const onResize = () => scheduleRepositionOnResize(root);
    window.addEventListener('resize', onResize);

    // 暴露清理函数
    dependencies.installCleanup(root, onResize, () => {
      finishDrag();
      if (state.layout.resizeRaf !== null) cancelAnimationFrame(state.layout.resizeRaf);
      detachMessageInvalidation?.();
    });
    scheduleRepositionOnResize(root);

    dependencies.mountSettingsPanel();
    dependencies.installRadialGestures();
    dependencies.refreshSelectionActions();
    dependencies.log('UI 已注入');
  }

  return { updateFavPanelToggleButton, updateOutlineToggleButton, refreshButtonLayout, createToolbarPreview,
    updateToolbar, setToolbarCount, syncScaleControls, setRootScale, toggleOrientation, toggleCollapse,
    toggleToolbarVisibility, setToolbarTheme, buildUI };
}
