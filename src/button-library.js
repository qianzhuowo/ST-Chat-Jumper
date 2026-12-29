// Added 2026-12-23. Both editors consume the same local button registry.
import { drawArtwork, readArtwork, rememberArtwork } from './button-icons.js';
import { EXT_SETTINGS_KEY, ICONS, MAX_TOOLBARS } from './constants.js';
import { discover, floorControl, pickTarget, pressControl, resolveButton } from './button-discovery.js';

const messages = [
  { id:'ext-tuiqiao-lens', label:'推敲 · 前文透视', icon:'eye' },
  { id:'ext-baibai-tag', label:'柏宝绘 · 消息生图', icon:'picture' },
];
const icons = { layers:'图层', eye:'查看', picture:'图片', palette:'调色板', nib:'笔尖', note:'笔记', folder:'文件夹', pin:'图钉', radial:'轮盘' };
const same = (a,b) => a.scope === b.scope && a.key === b.key;
const make = (parent, tag, text, cls) => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
};
function button(parent, name, click) {
  const el = make(parent, 'button', name);
  el.type = 'button';
  el.addEventListener('click', click);
  return el;
}
function select(parent, label, choices) {
  const el = make(parent, 'select');
  el.setAttribute('aria-label', label);
  for (const [value, text] of choices) make(el, 'option', text).value = value;
  return el;
}

// The shield owns the whole tap, including the compatibility click on touch screens.
function pick(dialog, done) {
  const shield = make(document.body,'div');
  shield.id = 'stcj-pick-shield';
  shield.setAttribute('role','dialog');
  const cancel = make(shield,'button','点一下目标按钮 · 取消拾取');
  cancel.type = 'button';
  const controller = new AbortController();
  const opts = { capture:true, signal:controller.signal, passive:false };
  const timer = setTimeout(() => finish(null), 30000);
  function finish(item, dispose = false) {
    if (controller.signal.aborted) return;
    controller.abort();
    clearTimeout(timer);
    shield.remove();
    if (dispose || !dialog.isConnected) return;
    dialog.showModal();
    done(item);
  }
  const stop = e => e.stopImmediatePropagation();
  for (const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','touchmove']) {
    window.addEventListener(type, stop, opts);
  }
  window.addEventListener('contextmenu', e => { stop(e); e.preventDefault(); }, opts);
  window.addEventListener('keydown', e => {
    stop(e); e.preventDefault();
    if (['Escape','Enter',' '].includes(e.key)) finish(null);
  }, opts);
  window.addEventListener('click', e => {
    stop(e); e.preventDefault();
    if (e.target !== shield) return finish(null);
    const hit = document.elementsFromPoint(e.clientX,e.clientY).find(el => !shield.contains(el));
    finish(pickTarget(hit) || { invalid:true });
  }, opts);
  document.addEventListener('visibilitychange', () => finish(null), opts);
  window.addEventListener('pagehide', () => finish(null), opts);
  dialog.close();
  cancel.focus({preventScroll:true});
  return () => finish(null,true);
}

export function createButtonLibrary(deps, register, list, refresh) {
  const saved = new Map();
  let stopPick, frame, stopEvents;
  function queueSync() {
    if (frame != null || ![...saved.values()].some(s => s.item.follow)) return;
    frame = window.requestAnimationFrame?.(() => { frame = null; syncArtwork(); });
  }
  function updateArt(record, art) {
    if (record.art === art || (art && art.localName !== 'canvas' && art.isEqualNode(record.art || null))) return false;
    record.art = art;
    rememberArtwork(record.panel,art);
    return true;
  }
  function syncArtwork(found = []) {
    const cache = new Map();
    const byKey = new Map(found.map(item => [item.scope + ':' + item.key,item]));
    let changed = false;
    for (const record of saved.values()) {
      if (!record.item.follow) continue;
      const source = byKey.get(record.item.scope + ':' + record.item.key);
      if (source) {
        if (updateArt(record,source.art)) changed = true;
      } else if (!found.length || record.item.scope === 'manual') {
        const el = resolveButton(record.item,deps.getReadingMessage,cache);
        if (el && updateArt(record,readArtwork(el))) changed = true;
      }
    }
    if (changed) refresh();
  }
  function persist() {
    const ctx = deps.getHostContext();
    const settings = ctx.extensionSettings[EXT_SETTINGS_KEY] ??= {};
    settings.buttonLibrary = [...saved.values()].map(value => value.item);
    ctx.saveSettingsDebounced?.();
  }
  function attach({ id, scope, key, label, icon, follow = icon === 'layers' }, art) {
    if (saved.size >= 24 || typeof id !== 'string' || !/^ext-local-[a-z0-9]{1,30}$/.test(id) ||
        typeof key !== 'string' || !key || key.length > 160 || typeof scope !== 'string' || scope.length > 40 ||
        typeof icon !== 'string' || !Object.hasOwn(icons,icon)) throw Error('invalid binding');
    const item = { id, scope, key, label, icon, follow:follow === true };
    const off = register({ id, label, icon, open:() => {
      const el = resolveButton(item,deps.getReadingMessage);
      const record = saved.get(id);
      if (el && item.follow && updateArt(record,readArtwork(el))) refresh();
      if (!pressControl(el)) deps.toastInfo(label + ' 暂不可用，请检查当前楼或重新拾取按钮。');
    } });
    const panel = list().find(p => p.id === id);
    saved.set(id, { item, off, panel, art:item.follow ? art : null });
    if (item.follow && art) rememberArtwork(panel,art);
  }
  function mount() {
    for (const msg of messages) register({ ...msg, open(row) {
      if (!pressControl(floorControl(msg.id, row ?? deps.getReadingMessage()))) deps.toastInfo((row ? '长按的楼层' : '当前楼') + '没有可用的「' + msg.label + '」，请检查楼层和原插件设置。');
    } });
    const items = deps.getHostContext()?.extensionSettings?.[EXT_SETTINGS_KEY]?.buttonLibrary;
    if (Array.isArray(items)) for (const item of items.slice(0,24)) {
      try { attach(item); } catch { /* skip invalid or conflicting records */ }
    }
    const ctx = deps.getHostContext(), source = ctx?.eventSource;
    const types = ctx?.eventTypes || ctx?.event_types;
    if (source?.on && source.removeListener && types) {
      const events = [types.APP_READY,types.CHAT_CHANGED].filter(Boolean);
      for (const event of events) source.on(event,queueSync);
      stopEvents = () => { for (const event of events) source.removeListener(event,queueSync); };
    }
    queueSync();
  }
  function show(page, wheel) {
    const dialog = page.closest('dialog');
    function reset(title) {
      page.replaceChildren();
      make(page, 'h2', title);
      dialog.querySelector('.stcj-settings-window-body').scrollTop = 0;
    }
    function browse(note = '') {
      reset('插件按钮');
      const actions = make(page,'div',null,'stcj-lib-line');
      button(actions,'手动拾取', () => {
        stopPick = pick(dialog, item => {
          stopPick = null;
          if (!item || item.invalid) return browse(item ? '没有找到唯一的按钮，请选带固定标识的入口。' : '已取消拾取');
          edit(item);
        });
      }).dataset.pick = '';
      button(actions,'刷新列表', () => browse());
      const filter = make(actions, 'input');
      filter.type = 'search'; filter.placeholder = '查找按钮'; filter.setAttribute('aria-label','查找按钮');
      make(page,'p',note || '前文透视和消息生图跟随长按的楼层。悬浮条和快捷键取聊天区内可见高度最大的消息。','stcj-page-subtitle').setAttribute('role','status');
      const row = deps.getReadingMessage(), groups = new Map(), entries = list();
      const found = discover(row);
      syncArtwork(found);
      const add = (name,item,hint) => {
        let group = groups.get(name);
        if (!group) {
          group = make(page,'section',null,'stcj-lib-group');
          make(group,'h3',name);
          groups.set(name,group);
        }
        const b = button(group,'',() => edit(item));
        b.dataset.entry = item.id || item.scope;
        const mark = make(b,'span',null,'stcj-lib-icon');
        if (!drawArtwork(mark,item.art || saved.get(item.id)?.art)) mark.innerHTML = ICONS[item.icon || 'layers'];
        const info = make(b,'span',item.label);
        make(info,'small',hint);
      };
      for (const msg of messages) add('消息按钮',msg,floorControl(msg.id,row) ? '当前楼已找到' : '当前楼未找到 · 可预设');
      groups.get('消息按钮').classList.add('stcj-lib-priority');
      for (const {item} of saved.values()) add('已收藏',item,item.scope === 'floor' ? '跟随当前楼' : '已保存入口');
      for (const item of entries) {
        if (saved.has(item.id) || messages.some(msg => msg.id === item.id)) continue;
        const panel = ['ext-baibai','ext-tuiqiao'].includes(item.id);
        add('插件入口',item,panel ? '打开主界面' : '主动注册');
      }
      const collected = new Set([...saved.values()].map(s => s.item.scope + ':' + s.item.key));
      for (const item of found) {
        if (!collected.has(item.scope + ':' + item.key)) add('自动发现',item,item.group);
      }
      const none = make(page,'p','未找到匹配按钮，可试试手动拾取。','stcj-page-subtitle');
      none.hidden = true;
      filter.oninput = () => {
        const term = filter.value.trim().toLowerCase();
        let total = 0;
        for (const [name,group] of groups) {
          let count = 0;
          for (const b of group.querySelectorAll('button')) {
            b.hidden = !(name + b.textContent).toLowerCase().includes(term);
            if (!b.hidden) count++;
          }
          group.hidden = count === 0;
          total += count;
        }
        none.hidden = total > 0;
      };
    }
    function edit(target) {
      const existing = target.id ? list().find(p => p.id === target.id) : [...saved.values()].find(s => same(s.item,target))?.item;
      if (target.id && !existing) return browse('插件已退出，请重新选择。');
      reset(existing?.label || target.label);
      button(page,'‹ 返回列表', () => browse());
      const card = make(page,'section',null,'stcj-config-card stcj-lib-editor');
      const status = make(card,'p','选择使用位置，原按钮会保留。','stcj-settings-note');
      status.setAttribute('role','status');
      let name, icon;
      if (!existing) {
        status.textContent = target.scope.startsWith('qr--') ? '快捷回复可能发送消息或执行命令，请先确认内容。' :
          '只会在使用时点击原按钮。请确认该操作可信。';
        const form = make(card,'div',null,'stcj-lib-line');
        name = make(form,'input'); name.value = target.label; name.maxLength = 40; name.setAttribute('aria-label','按钮名称');
      }
      const record = saved.get(existing?.id);
      const original = target.art || (record && (readArtwork(resolveButton(record.item,deps.getReadingMessage)) || record.art));
      if (!existing || record) {
        const line = make(card,'div',null,'stcj-lib-line');
        const preview = make(line,'span',null,'stcj-lib-icon');
        icon = select(line,'按钮图标',[['auto',original ? '跟随原图标' : '自动 · 暂无原图标'],...Object.entries(icons)]);
        icon.value = !record || record.item.follow ? 'auto' : record.item.icon;
        icon.onchange = () => {
          if (icon.value === 'auto' && drawArtwork(preview,original)) return;
          preview.innerHTML = ICONS[icon.value === 'auto' ? 'layers' : icon.value];
        };
        icon.onchange();
        if (record) button(line,'保存图标',() => bind(() => '已更新图标，轮盘自定义图标仍优先。'));
      }
      function preference() {
        return { follow:icon.value === 'auto', icon:icon.value === 'auto' ? 'layers' : icon.value };
      }
      function bind(callback) {
        if (!deps.getHostContext()?.extensionSettings) { status.textContent = '宿主设置暂不可用。'; return; }
        let item = existing;
        if (!item) {
          if (!name.value.trim()) { status.textContent = '请输入按钮名称。'; return; }
          const id = 'ext-local-' + Date.now().toString(36) + Math.random().toString(36).slice(2,9);
          item = { id, label:name.value.trim(), ...preference(), scope:target.scope, key:target.key };
          try { attach(item,original); } catch { status.textContent = '无法添加，最多可收藏 24 个按钮。'; return; }
          persist();
        } else if (record && (preference().icon !== record.item.icon || preference().follow !== record.item.follow)) {
          item = { ...record.item, ...preference() };
          record.off();
          saved.delete(item.id);
          attach(item,original);
          persist();
        }
        if (!list().some(p => p.id === item.id)) return browse('插件已退出，请重新选择。');
        const result = callback(item);
        edit(item);
        page.querySelector('[role="status"]').textContent = result;
      }
      const line = make(card,'div',null,'stcj-lib-line');
      const bars = select(line,'目标悬浮条',Array.from({length:deps.getToolbarCount()},(_,i) => [i,'第 ' + (i+1) + ' 条悬浮条']));
      button(line,'加入悬浮条',() => bind(item => {
        const index = Number(bars.value), items = deps.getButtonSettings(index);
        items.find(b => b.id === item.id).enabled = true;
        deps.saveButtonSettings(items,index);
        if (existing) deps.refreshButtonLayout(); // New registration already queued a refresh.
        return '已加入第 ' + (index+1) + ' 条悬浮条，可在「悬浮条与导航」排序。';
      }));
      const slots = wheel.panelSlots();
      const radial = make(card,'div',null,'stcj-lib-line');
      const slot = select(radial,'目标轮盘格',[['','选择轮盘位置'],...slots.map((s,i) => [i,s.title])]);
      let confirmed = false;
      const place = button(radial,'加入轮盘',() => {
        const choice = slots[slot.value];
        if (!choice) return;
        if (choice.used && !confirmed) {
          confirmed = true;
          place.textContent = '确认替换';
          status.textContent = '将替换「' + choice.title + '」的动作和图标，保留二级分组。';
          return;
        }
        bind(item => choice.put(item) ? '已放入轮盘，可在「扇区与动作」调整或撤销。请确保已开启轮盘。' : '轮盘已变化或分组已满，请重新选择。');
      });
      place.disabled = true;
      slot.onchange = () => { confirmed = false; place.disabled = !slot.value; place.textContent = '加入轮盘'; };
      if (!existing) button(card,'仅收藏到按钮库',() => bind(() => '已收藏，可随时在两个编辑器中选用。'));
      if (saved.has(existing?.id)) {
        const drop = button(card,'移除收藏',() => {
          if (!drop.dataset.confirm) {
            drop.dataset.confirm = '1'; drop.textContent = '确认移除';
            status.textContent = '从悬浮条移除，轮盘原位置将保留为未注册动作。';
            return;
          }
          saved.get(existing.id).off(); saved.delete(existing.id);
          persist();
          for (let i=0;i<MAX_TOOLBARS;i++) {
            const items = deps.getButtonSettings(i);
            if (items.some(b => b.id === existing.id)) deps.saveButtonSettings(items.filter(b => b.id !== existing.id),i);
          }
          browse('已移除收藏');
        });
      }
    }
    browse();
  }
  return { mount, show, dispose() { stopEvents?.(); if (frame != null) window.cancelAnimationFrame?.(frame); stopPick?.(); stopPick = null; saved.clear(); } };
}
