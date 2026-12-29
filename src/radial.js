import { resolveSubringBounds, resolveWheelAppearance, arcHitIndex } from './radial-view.js';
import { normalizeRadialAppearance } from './radial-config.js';
export const requiredServices = ['getHostContext', 'getCurrentChatId', 'getRadialConfig', 'executeShortcutAction', 'createRadialView', 'loadIconLibrary', 'iconLibraryStatus', 'getCurrentFloor', 'listenChatSurface', 'isChatFrame', 'getSelectionInfo', 'shouldSuppressButtonAction', 'toastInfo'];

export function radialHitTest(x, y, center, count, deadZone, cancelDistance, rotation = 0) {
  const dx = x - center.x, dy = y - center.y;
  const distance = Math.hypot(dx, dy);
  if (!count || distance < deadZone || distance > cancelDistance) return -1;
  return Math.floor(((Math.atan2(dy, dx) + Math.PI / 2 - rotation * Math.PI / 180 + Math.PI / count + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * count) % count;
}
export function radialCenter(x, y, radius, width, height) {
  const margin = radius + 12;
  return { x: width < margin * 2 ? width / 2 : Math.max(margin, Math.min(width - margin, x)), y: height < margin * 2 ? height / 2 : Math.max(margin, Math.min(height - margin, y)) };
}
export function isRadialExcluded(target) {
  return !target?.closest || !!target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="button"], [role="combobox"], [role="slider"], summary, audio, video, [draggable="true"], [role="dialog"], dialog, .popup, [data-action="openRadial"], #stcj-root, #stcj-settings-window, #stcj-settings-panel, .stcj-favorites-modal');
}
// Message edit box (ST/TT share the frontend) and the bottom composer.
export const EDITOR_SELECTOR = '#curEditTextarea';
export const COMPOSER_SELECTOR = '#send_textarea';
// kind: 'mouse' | 'key' use the PC profile, 'touch' the mobile profile. Mouse/keyboard gestures cannot be
// confused with text selection, so the edit box may be opted in; a one-finger touch never is.
// `target` is the host-document element (a chat iframe for card content), `innerTarget` the element
// actually hit; controls inside a card are excluded exactly like host controls.
export function radialTargetAllowed({ target, innerTarget = target }, config, kind) {
  if (!config.enabled || !target?.closest) return false;
  if (kind !== 'touch') {
    if (config.pcEditor && target.closest(EDITOR_SELECTOR)) return true;
    if (config.pcComposer && target.closest(COMPOSER_SELECTOR)) return true;
  }
  if (isRadialExcluded(innerTarget) || (innerTarget !== target && isRadialExcluded(target))) return false;
  if (kind === 'key') return true;
  return (kind === 'touch' ? config.touchScope : config.mouseScope) === 'page' || !!target.closest('#chat');
}
export function createFeature({ state, dependencies }) {
  let detach = null, pending = null, active = null, holdTimer = null, submenuTimer = null;
  let taps = null, consumed = null, lastPoint = null, previousFocus = null;
  let launcherPress = null;
  const launchers = new Map();
  const clearHold = () => { clearTimeout(holdTimer); holdTimer = null; };
  const clearSubmenu = () => { clearTimeout(submenuTimer); submenuTimer = null; };
  const markConsumed = (x, y, other = null) => { consumed = { x, y, other, until: Date.now() + 400 }; };
  function nearConsumed(x, y, distance) {
    if (!consumed || consumed.until <= Date.now()) return false;
    return [consumed, consumed.other].some(p => p && Math.hypot(x - p.x, y - p.y) < distance);
  }
  function cancelRadial() {
    clearHold(); clearSubmenu();
    pending = null; taps = null; launcherPress = null; consumed = null;
    if (active) {
      active.selectionInfo = null;
      active.releaseTouch?.();
      active.overlay.remove(); active = null;
      if (previousFocus?.isConnected && previousFocus !== document.activeElement) previousFocus.focus?.({ preventScroll: true });
      previousFocus = null;
    }
  }
  // Keep one press-local resolver. The touch target itself is cleared on release,
  // while the wheel can stay open for a second tap or a child sector.
  function captureHeldRow(target) {
    const row = target?.closest?.('#chat > .mes[mesid]');
    const id = row?.getAttribute?.('mesid');
    if (!/^(0|[1-9]\d*)$/.test(id)) return () => null;
    const ctx = dependencies.getHostContext();
    const chatId = dependencies.getCurrentChatId(ctx);
    const message = ctx?.chat?.[id], swipe = message?.swipe_id, text = message?.mes;
    return () => {
      const live = dependencies.getHostContext();
      if (!message || live?.chat?.[id] !== message || message.swipe_id !== swipe || message.mes !== text ||
          dependencies.getCurrentChatId(live) !== chatId || !row.isConnected ||
          row.parentElement !== document.getElementById('chat') || row.getAttribute('mesid') !== id) return null;
      return row;
    };
  }
  function dispatch(action) {
    const { selectionInfo, heldRow } = active;
    cancelRadial();
    if (action) void dependencies.executeShortcutAction(action, selectionInfo, heldRow);
  }

  // Capture before the browser can move focus or collapse a range. The button
  // owns this press; neither a toolbar drag nor its compatibility click may fire.
  function bindRadialLauncher(button) {
    for (const [el, remove] of launchers) if (el === button || !el.isConnected) remove();
    const listeners = [];
    const on = (type, fn, options) => {
      button.addEventListener(type, fn, options);
      listeners.push(() => button.removeEventListener(type, fn, options));
    };
    const stop = e => { if (e.cancelable) e.preventDefault(); e.stopPropagation(); };
    const blocked = () => !button.isConnected || button.disabled || button.classList.contains('stcj-disabled') ||
      state.layout.isDragging || dependencies.shouldSuppressButtonAction();
    function launch(selectionInfo) {
      const viewport = window.visualViewport;
      const x = viewport ? viewport.offsetLeft + viewport.width / 2 : innerWidth / 2;
      const y = viewport ? viewport.offsetTop + viewport.height / 2 : innerHeight / 2;
      if (!openRadial(x, y, null, false, { keepFocus: true, selectionInfo })) {
        dependencies.toastInfo('请先在 Chat Jumper 设置中启用快捷轮盘。');
      }
    }
    for (const type of ['touchstart', 'touchend', 'mousedown', 'contextmenu', 'selectstart', 'dragstart']) on(type, stop, { passive: false });
    on('pointerdown', e => {
      stop(e);
      launcherPress = null;
      if (e.button !== 0 || e.isPrimary === false || blocked()) return;
      launcherPress = { button, id: e.pointerId, x: e.clientX, y: e.clientY, selectionInfo: dependencies.getSelectionInfo() };
      if (e.isTrusted) button.setPointerCapture?.(e.pointerId);
    });
    const owns = e => launcherPress?.button === button && launcherPress.id === e.pointerId;
    const moved = e => Math.hypot(e.clientX - launcherPress.x, e.clientY - launcherPress.y) >= 10;
    on('pointermove', e => { if (owns(e) && moved(e)) launcherPress = null; });
    on('pointercancel', e => { if (owns(e)) launcherPress = null; });
    on('lostpointercapture', e => { if (e.target === button && owns(e)) launcherPress = null; });
    on('pointerup', e => {
      stop(e);
      if (!owns(e)) return;
      const press = launcherPress;
      const drag = moved(e);
      launcherPress = null;
      const rect = button.getBoundingClientRect();
      if (drag || e.button !== 0 || e.isPrimary === false || blocked() || e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
      launch(press.selectionInfo);
      markConsumed(e.clientX, e.clientY);
    });
    on('click', e => {
      stop(e);
      if (e.detail === 0 && !active && !blocked()) launch(dependencies.getSelectionInfo());
    });
    if (button.tagName !== 'BUTTON') {
      button.tabIndex = 0;
      button.setAttribute('role', 'button');
      on('keydown', e => {
        if (e.defaultPrevented || (e.key !== 'Enter' && e.key !== ' ')) return;
        stop(e);
        if (!e.repeat && !active && !blocked()) launch(dependencies.getSelectionInfo());
      });
    }
    const unbind = () => {
      if (launcherPress?.button === button) launcherPress = null;
      for (const remove of listeners) remove();
      launchers.delete(button);
    };
    launchers.set(button, unbind);
    return unbind;
  }
  function menuById(id) { return active?.config.menus.find(m => m.id === id); }
  function computeWheelMetrics(config, menu, origin, activeSubmenu = null) {
    const baseApp = normalizeRadialAppearance(menu.appearance || config.appearance);
    const desiredRadius = config.radius * baseApp.scale / 100;
    const maxViewportRadius = Math.max(12, (Math.min(innerWidth, innerHeight) - 32) / 2);
    const submenus = [
      ...(activeSubmenu ? [activeSubmenu] : []),
      ...(menu.items || []).map(item => item?.submenu && config.menus.find(m => m.id === item.submenu)).filter(Boolean),
    ];
    const calcTotal = r => {
      if (!submenus.length) return r;
      const app = resolveWheelAppearance(config, menu, r);
      const inner = r * app.innerRatio / 100;
      let maxOuter = r;
      for (const sub of submenus) {
        const subApp = resolveWheelAppearance(config, sub, r);
        const { subOuter } = resolveSubringBounds(r, inner, subApp, false);
        if (subOuter > maxOuter) maxOuter = subOuter;
      }
      return maxOuter;
    };
    const unscaledTotal = calcTotal(desiredRadius);
    const scaleFactor = unscaledTotal > maxViewportRadius ? maxViewportRadius / unscaledTotal : 1;
    const radius = Math.max(12, desiredRadius * scaleFactor);
    const totalRadius = Math.min(maxViewportRadius, calcTotal(radius));
    const center = radialCenter(origin.x, origin.y, totalRadius, innerWidth, innerHeight);
    return { radius, totalRadius, center };
  }
  function render() {
    const a = active;
    const metrics = computeWheelMetrics(a.config, a.menu, a.origin, a.submenu);
    a.radius = metrics.radius;
    a.totalRadius = metrics.totalRadius;
    a.center = metrics.center;
    a.appearance = resolveWheelAppearance(a.config, a.menu, a.radius);
    a.subAppearance = a.submenu ? resolveWheelAppearance(a.config, a.submenu, a.radius) : null;
    a.overlay.replaceChildren();
    a.view = dependencies.createRadialView({
      menu: a.menu,
      appearance: a.appearance,
      radius: a.radius,
      selected: a.selected,
      submenu: a.submenu,
      subAppearance: a.subAppearance,
      subSelected: a.subSelected,
      parentIndex: a.lockedParentIndex,
      activeTier: 'main',
      onChoose: i => { if (active === a && a.pointerId == null) chooseMain(i); },
      onSubChoose: i => { if (active === a && a.pointerId == null) chooseSub(i); },
      // The centre always closes the whole wheel, also while a secondary ring is shown.
      onCenter: () => { if (active === a) cancelRadial(); },
      liveValues: a.liveValues,
    });
    const ring = a.view.element;
    ring.style.left = a.center.x + 'px';
    ring.style.top = a.center.y + 'px';
    a.overlay.append(ring);
    a.buttons = a.view.buttons;
    a.subButtons = a.view.subButtons || [];
    const hint = document.createElement('div');
    hint.className = 'stcj-radial-hint';
    const outerRadius = a.view.subringBounds ? a.view.subringBounds.subOuter : a.radius;
    const titleLabel = a.submenu ? `${a.menu.label} › ${a.submenu.label} (同屏二级)` : a.menu.label;
    hint.textContent = titleLabel + ' · ' + (a.pointerId != null ? '外滑选子轮盘 / 内退解锁 / 中心取消' : '点击选择 / 方向键、Enter（Shift+Enter 进入二级）') + ' · Esc 取消';
    hint.style.top = Math.min(innerHeight - 32, a.center.y + outerRadius + 8) + 'px';
    a.overlay.append(hint);
  }
  function openSubmenu(id, parentIndex, focusSub = false) {
    const sub = menuById(id);
    if (!sub) return;
    clearSubmenu();
    const changed = active.submenu?.id !== sub.id || active.lockedParentIndex !== parentIndex;
    active.submenu = sub;
    active.lockedParentIndex = parentIndex;
    active.selected = parentIndex;
    if (changed) active.subSelected = -1;
    if (focusSub) {
      active.focusTier = 'sub';
      active.enterPoint = lastPoint ? { ...lastPoint } : null;
    }
    if (changed) render();
  }
  function closeSubmenu() {
    if (!active) return;
    clearSubmenu();
    active.submenu = null;
    active.subSelected = -1;
    active.lockedParentIndex = -1;
    active.enteredSubring = false;
    active.focusTier = 'main';
    render();
  }
  function chooseMain(index, enterChild = false) {
    if (!active) return;
    const item = active.menu.items[index];
    // A parent cell with its own action executes it; its child ring opens on hover/slide
    // (or Shift+Enter). A parent without an action keeps opening its child ring.
    if (item?.submenu && (!item.action || enterChild)) {
      active.pointerId = null;
      openSubmenu(item.submenu, index, true);
      render();
      return;
    }
    dispatch(item?.action);
  }
  function chooseSub(index) {
    if (!active?.submenu) return;
    dispatch(active.submenu.items[index]?.action);
  }
  // keepFocus: opened from an on-screen button while typing; leave focus (and the soft keyboard) in the editor.
  function openRadial(x = innerWidth / 2, y = innerHeight / 2, pointerId = null, touch = false, { keepFocus = false, selectionInfo, holdTarget } = {}) {
    cancelRadial();
    const config = dependencies.getRadialConfig(); if (!config.enabled) return false;
    const menu = config.menus.find(m => m.id === 'main');
    const metrics = computeWheelMetrics(config, menu, { x, y });
    const overlay = document.createElement('div'); overlay.id = 'stcj-radial'; overlay.className = 'stcj-radial-overlay';
    overlay.tabIndex = -1; overlay.setAttribute('aria-label', 'Chat Jumper 快捷轮盘');
    previousFocus = document.activeElement;
    // Live values are read once before the overlay covers the chat; it cannot scroll while open.
    const needsFloor = config.menus.some(m => m.items.some(i => i.action?.type === 'plugin' && i.action.id === 'currentFloor'));
    const liveValues = { floor: needsFloor ? dependencies.getCurrentFloor() : null };
    active = {
      config,
      selectionInfo: selectionInfo === undefined ? dependencies.getSelectionInfo() : selectionInfo,
      holdTarget,
      liveValues,
      center: metrics.center,
      radius: metrics.radius,
      totalRadius: metrics.totalRadius,
      overlay,
      pointerId,
      touch,
      origin: { x, y },
      menu,
      selected: -1,
      submenu: null,
      subAppearance: null,
      subSelected: -1,
      lockedParentIndex: -1,
      enteredSubring: false,
      focusTier: 'main',
    };
    overlay.addEventListener('mousedown', e => e.preventDefault());
    overlay.addEventListener('click', e => { if (e.target === overlay) cancelRadial(); });
    document.body.append(overlay); render(); if (!keepFocus) overlay.focus({ preventScroll: true });
    // Custom icons come from the separate user icon file; re-render once it arrives.
    const userIcon = id => id?.startsWith('user:');
    const needsIcons = userIcon(config.appearance?.centerIconId) ||
      config.menus.some(m => userIcon(m.appearance?.centerIconId) || m.items.some(i => userIcon(i.iconId)));
    if (needsIcons && dependencies.loadIconLibrary && !dependencies.iconLibraryStatus?.().loaded) { const opened = active; void dependencies.loadIconLibrary().then(() => { if (active === opened) render(); }); }
    return true;
  }
  // Painted area: the primary ring with its centre, plus the visible secondary arc.
  function onWheel(x, y) {
    const a = active; if (!a) return false;
    const distance = Math.hypot(x - a.center.x, y - a.center.y);
    if (distance <= a.radius) return true;
    if (!a.submenu) return false;
    const bounds = a.view.subringBounds || resolveSubringBounds(a.radius, a.radius * a.appearance.innerRatio / 100, a.subAppearance, false);
    if (distance < bounds.subInner || distance > bounds.subOuter) return false;
    const arc = a.view.subArc;
    return !arc || arcHitIndex(Math.atan2(y - a.center.y, x - a.center.x) * 180 / Math.PI, arc, a.submenu.items.length) >= 0;
  }
  function selectAt(x, y) {
    const a = active; if (!a) return;
    if (a.touch && a.pointerId != null && Math.hypot(x - a.origin.x, y - a.origin.y) < 10) return;
    // A submenu must receive a fresh movement, never inherit its parent's release.
    if (a.enterPoint && Math.hypot(x - a.enterPoint.x, y - a.enterPoint.y) < 8) return;
    a.enterPoint = null;
    const inner1 = a.radius * a.appearance.innerRatio / 100;
    const primaryCancel = Math.max(a.config.cancelDistance, a.radius + 40);
    const distance = Math.hypot(x - a.center.x, y - a.center.y);

    // 1. Center deadzone clears both primary and secondary hits.
    if (distance < inner1) {
      clearSubmenu();
      a.selected = -1;
      a.subSelected = -1;
      a.enteredSubring = false;
      a.lockedParentIndex = -1;
      a.focusTier = 'main';
      if (a.submenu) { a.submenu = null; render(); }
      else { a.view.setSelected(-1); a.view.setSubSelected(-1); }
      return;
    }

    // 2. If a submenu is open on the same screen, handle outer ring hit-testing, parent lock & inward hysteresis unlock.
    if (a.submenu) {
      const bounds = a.view.subringBounds || resolveSubringBounds(a.radius, inner1, a.subAppearance, false);
      const outerCancel = Math.max(primaryCancel, bounds.subOuter + 36);
      const unlockRadius = Math.max(inner1 + 6, a.radius - 12);

      if (distance > outerCancel) {
        clearSubmenu();
        a.selected = -1;
        a.subSelected = -1;
        a.view.setSelected(-1);
        a.view.setSubSelected(-1);
        return;
      }

      if (distance >= bounds.subInner) {
        a.enteredSubring = true;
        a.focusTier = 'sub';
        if (a.lockedParentIndex >= 0 && a.selected !== a.lockedParentIndex) {
          a.selected = a.lockedParentIndex;
          a.view.setSelected(a.selected);
        }
        const subArc = a.view.subArc;
        const rawSub = distance > bounds.subOuter
          ? -1
          : subArc
            ? arcHitIndex(Math.atan2(y - a.center.y, x - a.center.x) * 180 / Math.PI, subArc, a.submenu.items.length)
            : radialHitTest(x, y, a.center, a.submenu.items.length, bounds.subInner, bounds.subOuter, a.view.subRotation ?? a.subAppearance.rotation);
        const subItem = rawSub >= 0 ? a.submenu.items[rawSub] : null;
        // Empty secondary area clears hit to prevent mis-triggering.
        const nextSub = subItem?.action ? rawSub : -1;
        if (nextSub !== a.subSelected) {
          a.subSelected = nextSub;
          a.view.setSubSelected(nextSub);
        }
        return;
      }

      if (a.enteredSubring && distance > unlockRadius) {
        // Hysteresis band: keep parent sector locked while clearing outer hit.
        if (a.lockedParentIndex >= 0 && a.selected !== a.lockedParentIndex) {
          a.selected = a.lockedParentIndex;
          a.view.setSelected(a.selected);
        }
        if (a.subSelected !== -1) {
          a.subSelected = -1;
          a.view.setSubSelected(-1);
        }
        return;
      }

      // Retreated inward past hysteresis threshold: unlock parent and return to primary ring.
      a.enteredSubring = false;
      a.focusTier = 'main';
      if (a.subSelected !== -1) {
        a.subSelected = -1;
        a.view.setSubSelected(-1);
      }
    }

    // 3. Primary ring hit test.
    if (distance > primaryCancel) {
      clearSubmenu();
      a.selected = -1;
      a.subSelected = -1;
      a.view.setSelected(-1);
      a.view.setSubSelected(-1);
      return;
    }
    const rawPrimary = radialHitTest(x, y, a.center, a.menu.items.length, inner1, primaryCancel, a.appearance.rotation);
    const primaryItem = rawPrimary >= 0 ? a.menu.items[rawPrimary] : null;
    // Empty primary slot clears hit to prevent mis-triggering.
    const i = (primaryItem?.action || primaryItem?.submenu) ? rawPrimary : -1;
    if (i === a.selected && ((primaryItem?.submenu && a.submenu?.id === primaryItem.submenu) || (!primaryItem?.submenu && !a.submenu))) return;
    clearSubmenu();
    a.selected = i;
    a.subSelected = -1;
    if (primaryItem?.submenu) {
      openSubmenu(primaryItem.submenu, i, false);
      submenuTimer = setTimeout(() => {
        if (active === a && a.selected === i && a.submenu?.id === primaryItem.submenu) {
          a.focusTier = 'sub';
          a.enterPoint = lastPoint ? { ...lastPoint } : null;
        }
      }, a.config.submenuDelay);
    } else if (a.submenu) {
      closeSubmenu();
      a.selected = i;
      a.view.setSelected(i);
    } else {
      a.view.setSelected(i);
    }
  }
  function installRadialGestures() {
    detach?.();
    const listeners = [];
    const on = (target, type, fn, options) => { target.addEventListener(type, fn, options); listeners.push(() => target.removeEventListener(type, fn, options)); };
    // Gesture input: host document plus chat card iframes, in host viewport coordinates.
    const surface = (type, fn, options) => { listeners.push(dependencies.listenChatSurface(type, fn, options)); };
    const modifier = (e, name) => {
      const required = name === 'altShift' ? ['alt', 'shift'] : name === 'ctrlShift' ? ['ctrl', 'shift'] : name === 'none' ? [] : [name];
      return ['alt', 'ctrl', 'shift', 'meta'].every(key => !!e[`${key}Key`] === (required.includes(key)));
    };
    const contains = (el, target) => !!el && (target === el || el.contains?.(target));
    function holding(target) {
      const origin = pending?.mode === 'longPress' && !pending.second ? pending.target : active?.holdTarget;
      return contains(origin, target);
    }
    const allowPair = (input, c) => c.enabled && c.touchTwoFinger &&
      (input.target.closest?.(EDITOR_SELECTOR) || radialTargetAllowed(input, c, 'touch'));
    function startHold(p) {
      if (pending !== p || !openRadial(p.x, p.y, p.id, true, { keepFocus: true, selectionInfo: p.selectionInfo, holdTarget: p.target })) return;
      active.heldRow = p.heldRow;
      // Keep ordinary scrolling passive. Only an activated hold owns its original touch stream.
      active.releaseTouch = dependencies.listenChatSurface('touchmove', ({ event, innerTarget }) => {
        if (holding(innerTarget) && event.cancelable) event.preventDefault();
      }, { capture: true, passive: false });
    }
    surface('pointerdown', input => {
      const { event: e, x, y, frame, innerTarget } = input;
      consumed = null;
      if (active) {
        if (active.pointerId != null && e.pointerId !== active.pointerId) cancelRadial();
        else if (active.pointerId == null && !onWheel(x, y)) {
          cancelRadial(); markConsumed(x, y);
          e.stopImmediatePropagation();
        }
        if (e.cancelable) e.preventDefault();
        return;
      }
      const c = dependencies.getRadialConfig();
      const touch = e.pointerType === 'touch';
      // A pair must consist of two overlapping touches on the same allowed surface.
      // Keep the first touch's snapshot even if the first native tap clears the range.
      if (e.isPrimary === false) {
        const p = pending;
        if (touch && p?.touch && !p.second && p.frame === frame && p.id !== e.pointerId &&
            Date.now() - p.time < 250 && allowPair(input, c)) {
          clearHold(); taps = null;
          p.second = { id: e.pointerId, x, y };
        } else cancelRadial();
        return;
      }
      const allowed = radialTargetAllowed(input, c, touch ? 'touch' : 'mouse');
      const mode = touch && allowed ? c.touchMode : 'off';
      if (touch ? mode === 'off' && !allowPair(input, c)
                : !allowed || !c.mouseEnabled || e.button !== c.mouseButton || !modifier(e, c.modifier)) {
        cancelRadial();
        return;
      }
      clearHold(); launcherPress = null;
      const time = Date.now();
      if (taps && (mode !== 'multiTap' || taps.frame !== frame || time - taps.time > c.tapInterval || Math.hypot(x - taps.x, y - taps.y) > 24)) taps = null;
      const selectionInfo = taps ? taps.selectionInfo : dependencies.getSelectionInfo();
      pending = { id: e.pointerId, x, y, touch, time, config: c, frame, target: innerTarget, mode, selectionInfo };
      if (mode === 'longPress') {
        pending.heldRow = captureHeldRow(input.target);
        holdTimer = setTimeout(startHold, c.longPress, pending);
      }
    }, true);
    function contact(p, id) { return p?.id === id ? p : p?.second?.id === id ? p?.second : null; }
    surface('pointermove', ({ event: e, x, y }) => {
      lastPoint = { x, y };
      const p = pending;
      const point = contact(p, e.pointerId);
      if (point && Math.hypot(x - point.x, y - point.y) >= (p.touch ? 10 : p.config.threshold)) {
        if (p.touch) cancelRadial(); // Scrolling/pinching always wins before activation.
        else if (openRadial(p.x, p.y, p.id, false, { selectionInfo: p.selectionInfo })) markConsumed(p.x, p.y);
      }
      if (active && (active.pointerId == null || active.pointerId === e.pointerId)) {
        selectAt(x, y);
        if (active.pointerId != null && e.cancelable) e.preventDefault();
      }
    }, { capture: true, passive: false });
    function finishTap(p, point, e, x, y) {
      const now = Date.now();
      if (Math.hypot(x - point.x, y - point.y) >= 10) { cancelRadial(); return; }
      if (p.second) {
        if (now - p.time >= 400 || !dependencies.getRadialConfig().touchTwoFinger) { cancelRadial(); return; }
        point.up = true;
        if (e.cancelable) e.preventDefault();
        e.stopImmediatePropagation();
        if (!p.up || !p.second.up) return;
        openRadial((p.x + p.second.x) / 2, (p.y + p.second.y) / 2, null, true, { keepFocus: true, selectionInfo: p.selectionInfo });
        markConsumed(p.x, p.y, p.second);
        return;
      }
      clearHold(); pending = null;
      if (p.mode !== 'multiTap' || now - p.time >= p.config.tapInterval) { taps = null; return; }
      if (!taps) taps = { count: 0, x: p.x, y: p.y, frame: p.frame, selectionInfo: p.selectionInfo };
      taps.count++; taps.time = now;
      if (taps.count < p.config.tapCount) {
        holdTimer = setTimeout(() => { taps = null; }, p.config.tapInterval);
        return;
      }
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      openRadial(p.x, p.y, null, true, { keepFocus: true, selectionInfo: p.selectionInfo });
      markConsumed(p.x, p.y);
    }
    surface('pointerup', ({ event: e, x, y }) => {
      const point = contact(pending, e.pointerId);
      if (point) {
        if (pending.touch) finishTap(pending, point, e, x, y);
        else pending = null;
        return;
      }
      if (!active || active.pointerId !== e.pointerId) return;
      e.stopImmediatePropagation(); // Activated gestures own this release (including pin-pick listeners).
      if (e.cancelable) e.preventDefault();
      active.releaseTouch?.(); active.releaseTouch = null; active.holdTarget = null;
      const i = active.selected;
      if (active.enteredSubring) {
        if (active.subSelected >= 0) chooseSub(active.subSelected);
        else cancelRadial();
      } else if (i < 0 && active.touch && Math.hypot(x - active.origin.x, y - active.origin.y) < 10) {
        active.pointerId = null;
        render();
      } else if (i < 0) cancelRadial();
      else chooseMain(i);
      markConsumed(x, y);
    }, { capture: true, passive: false });
    // Never disable native selection or context menus for unrelated controls or floors.
    for (const type of ['selectstart', 'contextmenu', 'dragstart']) surface(type, ({ event: e, innerTarget, x, y }) => {
      if (holding(innerTarget) || contains(active?.overlay, innerTarget) || (type === 'contextmenu' && nearConsumed(x, y, 80))) {
        if (e.cancelable) e.preventDefault();
      } else if (type === 'dragstart') cancelRadial();
    }, true);
    surface('click', ({ event: e, x, y }) => {
      if (e.detail !== 0 && nearConsumed(x, y, 40)) { e.preventDefault(); e.stopImmediatePropagation(); consumed = null; }
    }, true);
    surface('keydown', input => {
      const e = input.event;
      if (!active && e.key === 'Escape') { cancelRadial(); return; }
      if (active) {
        if (e.key === 'Escape' || e.key === 'Tab') { cancelRadial(); if (e.key === 'Escape') e.preventDefault(); return; }
        if (e.key === 'Backspace') {
          e.preventDefault();
          if (active.submenu) closeSubmenu();
          return;
        }
        if (e.key.startsWith('Arrow')) {
          e.preventDefault(); clearSubmenu();
          const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
          if (active.focusTier === 'sub' && active.submenu) {
            const count = active.submenu.items.length; if (!count) return;
            active.subSelected = (active.subSelected + step + count) % count;
            active.view.setSubSelected(active.subSelected);
            return;
          }
          const count = active.menu.items.length; if (!count) return;
          active.selected = (active.selected + step + count) % count;
          const item = active.menu.items[active.selected];
          if (item?.submenu) openSubmenu(item.submenu, active.selected, false);
          else if (active.submenu) { closeSubmenu(); active.selected = (active.selected + count) % count; active.view.setSelected(active.selected); }
          else active.view.setSelected(active.selected);
          return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (active.focusTier === 'sub' && active.submenu) {
            if (active.subSelected >= 0) chooseSub(active.subSelected);
          } else {
            chooseMain(active.selected, e.shiftKey);
          }
        }
        return;
      }
      const c = dependencies.getRadialConfig();
      if (!e.repeat && c.keyboardEnabled && radialTargetAllowed(input, c, 'key') && e.key.toLowerCase() === c.key && modifier(e, c.keyModifier)) {
        e.preventDefault(); openRadial(lastPoint?.x, lastPoint?.y);
      }
    }, true);
    surface('pointercancel', cancelRadial, true);
    surface('scroll', ({ frame }) => { if (!frame || frame === pending?.frame || frame === taps?.frame) cancelRadial(); }, true);
    on(document, 'visibilitychange', () => { if (document.hidden) cancelRadial(); });
    // Pressing into a chat card moves focus into its iframe, which blurs the host window mid-gesture.
    on(window, 'blur', () => { if (!dependencies.isChatFrame(document.activeElement)) cancelRadial(); });
    on(window, 'resize', cancelRadial);
    detach = () => { listeners.forEach(remove => remove()); cancelRadial(); detach = null; };
    return detach;
  }
  function destroyRadial() {
    detach?.(); cancelRadial();
    for (const remove of launchers.values()) remove();
  }
  return { bindRadialLauncher, openRadial, cancelRadial, installRadialGestures, destroyRadial };
}
