// Added 2026-12-23. Resolve controls at use time, never persist a DOM path or message ID.
import { readArtwork } from './button-icons.js';
const areas = {
  floor: ['当前楼', '.mes_button,button,[role="button"]'],
  extensionsMenu: ['魔杖', '.list-group-item,button,[role="button"],.menu_button'],
  'top-settings-holder': ['顶栏', '.drawer-toggle'],
  'qr--bar': ['快捷回复', '.qr--button'],
  'qr--popout': ['快捷回复', '.qr--button'],
  extensions_settings: ['扩展设置', '.inline-drawer-toggle,.inline-drawer-header'],
  extensions_settings2: ['扩展设置', '.inline-drawer-toggle,.inline-drawer-header'],
};
const floating = 'button,[role="button"],.interactable,.menu_button,[id*="float" i],[id*="launcher" i],[id*="fab" i],[id*="orb" i]';
const avoid = '#stcj-root,#stcj-settings-window,#stcj-settings-panel,#stcj-radial,[id^="stcj-"],.mes_text,.mes_reasoning,.mes_reasoning_content,.mes_edit_buttons,[contenteditable="true"],a[href],#send_but,#send_textarea,.swipe_right,.swipe_left,.extraMesButtonsHint';
const bar = '.mes_buttons,.mes-buttons,.mes_footer,.rbt-mes-actions,.extraMesButtons,[role="toolbar"],.ch_name';
const clean = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
const safe = el => el instanceof HTMLElement && !el.closest(avoid) && !el.matches('input,textarea,select,button[type="submit"],button[type="reset"]') && !(el.form && el.type === 'submit');
const enabled = el => el?.isConnected && !el.closest('[disabled],[aria-disabled="true"],[data-running="1"],.disabled,[inert]');
const known = [
  ['ext-tuiqiao-lens','button[data-tuiqiao-floor],button.tq-floor-lens'],
  ['ext-baibai-tag','.bbi-tag-action'],
  ['ext-baibai','#bbi-menu-item,#bbi-topbar-button'],
  ['ext-tuiqiao','#tuiqiao-wand,#tuiqiao-open,#tuiqiao-gate'],
];

function onRow(el, row) {
  return safe(el) && el.closest('.mes') === row && (el.closest(bar)?.closest('.mes') === row || el.matches('button[data-tuiqiao-floor="bottom"]'));
}

export function floorControl(id, row) {
  if (!row || row.matches('[is_user="true"],[data-is-user="true"]')) return null;
  const selector = known.find(([key]) => key === id)?.[1];
  if (!selector) return null;
  const targets = [...row.querySelectorAll(selector)].filter(el => onRow(el, row) &&
    (id !== 'ext-tuiqiao-lens' || !el.dataset.index || el.dataset.index === row.getAttribute('mesid')));
  const top = targets.filter(el => el.dataset.tuiqiaoFloor !== 'bottom');
  return top.length === 1 ? top[0] : targets.length === 1 ? targets[0] : null;
}

function describe(el, scope) {
  if (!safe(el) || known.some(([,selector]) => el.closest(selector))) return null;
  const qr = scope.startsWith('qr--');
  const name = qr ? clean(el.querySelector('.qr--button-label')?.textContent ?? el.textContent) :
    clean(el.getAttribute('aria-label') || el.title || el.querySelector('.drawer-icon')?.title || el.textContent);
  let key;
  if (scope === 'floor') {
    if (el.matches('.sd_message_gen')) return null;
    // Never bind a per-message id, stock message action or Font Awesome class.
    if ([...el.classList].some(s => /^mes_/.test(s) && s !== 'mes_button')) return null;
    const cls = [...el.classList].find(s => /^[a-z][\w]*[-_][\w-]+$/i.test(s) && !/^(fa-|mes_|menu_|stcj-|text_|icon-)/i.test(s));
    if (el.dataset.action && /^[a-z][\w-]*$/i.test(el.dataset.action)) key = 'action:' + el.dataset.action;
    else if (cls) key = 'class:' + cls;
  } else if (qr) {
    if (name) key = 'label:' + name;
  } else if (el.id) key = 'id:' + el.id;
  else {
    const owner = el.parentElement?.closest('[id]')?.id;
    if (owner && owner !== scope && !owner.includes(':')) key = 'owner:' + owner + ':' + name;
    else if (name && scope !== 'manual') key = 'label:' + name;
  }
  if (!key || key.length > 160) return null;
  return { scope, key, label: (name || key.split(':')[1]).slice(0, 40), group: areas[scope]?.[0] || '悬浮入口' };
}

function candidates(scope, row) {
  const root = scope === 'floor' ? row : document.getElementById(scope);
  const matches = new Map();
  if (!root) return matches;
  for (const el of root.querySelectorAll(areas[scope][1])) {
    if (scope === 'floor' && !onRow(el, row)) continue;
    const item = describe(el, scope);
    if (item) matches.set(item.key, matches.has(item.key) ? null : { item, el });
  }
  return matches;
}

function manual(el) {
  if (!el || el.closest('#chat,#send_form,#qr--bar,#qr--popout,#extensionsMenu,#top-settings-holder,#extensions_settings,#extensions_settings2') || !el.matches(floating)) return null;
  if (!el.id && (!el.parentElement?.id || el.parentElement.childElementCount > 32)) return null;
  const item = describe(el, 'manual');
  if (!item || el.id) return item;
  return [...el.parentElement.children].filter(child => child.matches(floating) && describe(child,'manual')?.key === item.key).length === 1 ? item : null;
}

export function discover(row) {
  const results = [];
  for (const scope of Object.keys(areas)) {
    const group = candidates(scope,row);
    for (const found of group.values()) if (found) results.push({ ...found.item, art:readArtwork(found.el) });
  }
  for (const host of document.body.children) {
    if (host.id === 'chat' || Object.hasOwn(areas, host.id) || host.matches('script,style,link,dialog,form,#sheld')) continue;
    const item = manual(host);
    if (item) { results.push({ ...item, art:readArtwork(host) }); continue; }
    if (!host.id || host.childElementCount > 16 || host.matches(avoid)) continue;
    for (const child of host.children) {
      if (!child.matches(floating) || !/float|fab|orb|launcher|open|toggle/i.test(child.id || host.id)) continue;
      const nested = manual(child);
      if (nested) results.push({ ...nested, art:readArtwork(child) });
    }
  }
  return results;
}

export function resolveButton({ scope, key }, getReadingMessage, cache) {
  if (scope === 'manual' && key.startsWith('id:')) {
    const el = document.getElementById(key.slice(3));
    return manual(el)?.key === key ? el : null;
  }
  if (scope === 'manual' && key.startsWith('owner:')) {
    const host = document.getElementById(key.split(':')[1]);
    if (!host || host.childElementCount > 32) return null;
    return [...host.children].find(child => child.matches(floating) && describe(child,'manual')?.key === key && manual(child)) || null;
  }
  if (!Object.hasOwn(areas, scope)) return null;
  const group = cache?.get(scope) ?? candidates(scope, scope === 'floor' ? getReadingMessage() : null);
  cache?.set(scope,group);
  return group.get(key)?.el ?? null;
}

export function pickTarget(hit) {
  if (!hit || hit.closest(avoid)) return null;
  const row = hit.closest('#chat > .mes[mesid]');
  for (const [id, selector] of known) {
    const el = hit.closest(selector);
    if (el && (row ? onRow(el, row) : !el.closest('#chat'))) return { id };
  }
  for (const [scope, [,selector]] of Object.entries(areas)) {
    const root = scope === 'floor' ? row : document.getElementById(scope);
    const el = hit.closest(selector);
    if (!el || !root?.contains(el)) continue;
    const item = describe(el, scope);
    if (item && candidates(scope, row).get(item.key)?.el === el) return { ...item, art:readArtwork(el) };
    return null;
  }
  const el = hit.closest(floating);
  for (const control of [el, el?.parentElement?.closest(floating)]) {
    const item = manual(control);
    if (item) return { ...item, art:readArtwork(control) };
  }
  return null;
}

export function pressControl(el) {
  if (!enabled(el)) return false;
  el.click();
  return true;
}
