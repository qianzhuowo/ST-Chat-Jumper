// Adapted from ST-Chat-Jumper PR #5. Persist control identity, never a node, floor number or arbitrary selector.
const areas = {
  extensionsMenu: ['魔杖', '.list-group-item,button,[role="button"],.menu_button'],
  'top-settings-holder': ['顶栏', '.drawer-toggle'],
  extensions_settings: ['扩展设置', '.inline-drawer-toggle,.inline-drawer-header'],
  extensions_settings2: ['扩展设置', '.inline-drawer-toggle,.inline-drawer-header'],
  floor: ['楼层', '.mes_button,button,[role="button"]'],
  floating: ['浮动', 'button,[role="button"],.interactable,.menu_button,[id*="float" i],[id*="launcher" i],[id*="fab" i]'],
};
const exclude = '[id^="stcj-"],.stcj-bar,.stcj-settings-launcher,.mes_text,.mes_reasoning,.mes_reasoning_content,.mes_edit_buttons,[contenteditable="true"],a[href],form button:not([type="button"]),input,textarea,select,button[type="submit"],button[type="reset"],#send_but,#send_textarea,.swipe_right,.swipe_left,.extraMesButtonsHint,.sd_message_gen,[id^="qr--"],.qr--button';
const controls = '.mes_buttons,.mes-buttons,.mes_footer,.rbt-mes-actions,.extraMesButtons,[role="toolbar"],.ch_name';
const token = /^[a-z][\w.:-]{1,119}$/i;
const clean = text => (text || '').trim().replace(/\s+/g, ' ').slice(0, 70);

function describe(el, scope, root) {
  if (!(el instanceof HTMLElement) || el.closest(exclude) || (el.form && el.type === 'submit')) return null;
  let key;
  if (scope === 'floor') {
    if (el.closest('.mes') !== root || (!el.closest(controls) && !el.matches('button[data-tuiqiao-floor]'))) return null;
    if ([...el.classList].some(c => c.startsWith('mes_') && c !== 'mes_button')) return null;
    const cls = [...el.classList].find(c => /^[a-z][\w]*[-_][\w-]+$/i.test(c) && !/^(fa-|mes_|menu_|stcj-|text_|icon-|btn-|flex-|justify-|align-)/i.test(c));
    if (el.dataset.tuiqiaoFloor) key = 'lens:' + el.dataset.tuiqiaoFloor;
    else if (token.test(el.dataset.action || '')) key = 'action:' + el.dataset.action;
    else if (cls) key = 'class:' + cls;
  } else {
    if (el.closest('#chat,.mes,#message_template')) return null;
    if (scope === 'floating') {
      if (!token.test(el.id) || el.closest('#top-settings-holder,#extensionsMenu,#extensions_settings,#extensions_settings2,#send_form')) return null;
      if (!['fixed', 'absolute'].includes(getComputedStyle(el).position) && !/float|launcher|fab|orb/i.test(el.id)) return null;
    }
    if (token.test(el.id)) key = 'id:' + el.id;
    else {
      const owner = el.parentElement?.closest('[id]');
      if (owner && owner !== root && root.contains(owner) && token.test(owner.id)) key = 'owner:' + owner.id;
    }
  }
  if (!key || !validIdentity({ scope, key })) return null;
  const label = clean(el.getAttribute('aria-label') || el.title || el.querySelector('.drawer-icon')?.title || el.textContent) || key.slice(key.indexOf(':') + 1);
  const glyph = el.matches('.fa-solid,.fa-regular,.fa-brands') ? el : el.querySelector('.fa-solid,.fa-regular,.fa-brands');
  const icon = glyph && [...glyph.classList].find(c => /^fa-[a-z0-9-]+$/.test(c) && !/^fa-(solid|regular|brands|fw|sm|lg|xs|spin)$/.test(c));
  return { scope, key, label: `${areas[scope][0]} · ${label}`, icon: icon || 'fa-puzzle-piece' };
}

export function validIdentity({scope, key}) {
  if (!Object.hasOwn(areas, scope) || typeof key !== 'string') return false;
  const split = key.indexOf(':');
  const kind = key.slice(0, split);
  const value = key.slice(split + 1);
  if (scope === 'floor') return ['lens','action','class'].includes(kind) && /^[\w.:-]{1,120}$/.test(value);
  return (kind === 'id' || (scope !== 'floating' && kind === 'owner')) && token.test(value);
}

function candidates(scope, row, key) {
  if (!Object.hasOwn(areas, scope)) return new Map();
  const root = scope === 'floor' ? row : scope === 'floating' ? document.body : document.getElementById(scope);
  const matches = new Map();
  if (!root) return matches;
  const selector = scope === 'floating' && key ? '#' + CSS.escape(key.slice(3)) : areas[scope][1];
  for (const el of root.querySelectorAll(selector)) {
    if (scope === 'floating' && !el.matches(areas.floating[1])) continue;
    const item = describe(el, scope, root);
    if (!item) continue;
    // Ambiguous keys must not be picked, even if just one of the controls is enabled.
    matches.set(item.key, matches.has(item.key) ? null : { item, el });
  }
  return matches;
}

function usable(el, scope, row) {
  return el?.isConnected && !el.closest(':disabled,[disabled],[aria-disabled="true"],[data-running="1"],.disabled,[inert]') &&
    (scope !== 'floor' || el.dataset.index == null || el.dataset.index === row.getAttribute('mesid'));
}

// Snapshot for the settings list only. Never persist availability or retain elements.
export function discoverButtons(row, saved = []) {
  const groups = new Map();
  for (const scope of Object.keys(areas)) {
    if (scope !== 'floating') groups.set(scope, candidates(scope, row));
  }
  const result = [];
  function add(item, target) {
    const state = !target ? '未检测到' : usable(target.el, item.scope, row) ? '可用' : '暂不可用';
    result.push({ item, source: areas[item.scope][0], state });
  }
  for (const item of saved) {
    const matches = groups.get(item.scope) ?? candidates(item.scope, row, item.key);
    add(item, matches.get(item.key));
    matches.delete(item.key);
  }
  for (const matches of groups.values()) {
    for (const target of matches.values()) if (target) add(target.item, target);
  }
  return result;
}

function identify(target) {
  if (!target || target.closest(exclude)) return null;
  const row = target.closest('#chat > .mes[mesid]');
  for (const [scope, [, selector]] of Object.entries(areas)) {
    const el = target?.closest(selector);
    if (!el) continue;
    const hint = scope === 'floating' ? 'id:' + el.id : undefined;
    if (hint && !el.id) continue;
    for (const match of candidates(scope, row, hint).values()) if (match?.el === el) return match.item;
  }
  return null;
}

export function invokeButton(item, row, notify) {
  const el = candidates(item.scope, row, item.key).get(item.key)?.el;
  if (!usable(el, item.scope, row)) {
    notify('找不到唯一可用的「' + item.label + '」，请检查插件或重新拾取。');
    return false;
  }
  el.click();
  return true;
}

// The shield owns the entire pointer sequence, including the compatibility click.
// Hit-test through it without dispatching any event to the underlying control.
export function pickButton(dialog, done) {
  const shield = document.createElement('div');
  shield.id = 'stcj-pick-shield';
  shield.innerHTML = '<button type="button">点击要拾取的插件按钮 · 点此或按 Esc 取消</button>';
  const controller = new AbortController();
  const dispose = () => { controller.abort(); shield.remove(); delete dialog.dataset.picking; };
  const options = { capture: true, signal: controller.signal };
  function finish(item, cancelled = false) {
    dispose();
    if (!dialog.isConnected) return;
    dialog.showModal();
    if (!cancelled) done(item);
  }
  const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'contextmenu']) shield.addEventListener(type, stop, options);
  shield.addEventListener('click', e => {
    stop(e);
    if (e.target !== shield) return finish(null, true);
    shield.style.pointerEvents = 'none';
    const target = document.elementFromPoint(e.clientX, e.clientY);
    finish(identify(target));
  }, options);
  window.addEventListener('keydown', e => { stop(e); if (e.key === 'Escape') finish(null, true); }, options);
  window.addEventListener('pagehide', dispose, options);
  dialog.dataset.picking = 'true';
  dialog.close();
  document.body.append(shield);
  return dispose;
}
