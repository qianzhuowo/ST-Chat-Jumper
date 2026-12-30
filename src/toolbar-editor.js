import { qrPicker } from './quick-replies.js';
// Dialog-local UI state only. The toolbar service owns both real bars and preview markup.
export function mountToolbarEditor(host, {
  pickIcon, removePicked, getBar, getToolbarCount, setToolbarCount, getButtonSettings, persistButtons, updateToolbar,
  createToolbarPreview, getRootScalePercent, getButtonLabel, isButtonAvailable, status,
}) {
  host.innerHTML = `
    <div class="stcj-bars-head">
      <label>数量<select id="stcj-toolbar-count" aria-label="悬浮条数量">
        <option value="1">1 条</option><option value="2">2 条</option><option value="3">3 条</option>
      </select></label>
      <div class="stcj-bars-switch" role="group" aria-label="选择要编辑的悬浮条">
        <button type="button" data-toolbar-index="0">条 1</button>
        <button type="button" data-toolbar-index="1">条 2</button>
        <button type="button" data-toolbar-index="2">条 3</button>
      </div>
    </div>
    <div class="stcj-bars-options">
      <div class="stcj-segment" role="group" aria-label="当前悬浮条方向">
        <button type="button" data-orientation="vertical">↕ 竖向</button>
        <button type="button" data-orientation="horizontal">↔ 横向</button>
      </div>
      <label>拖拽柄<input id="stcj-toolbar-drag" type="checkbox"></label>
    </div>
    <div class="stcj-bars-workbench">
      <div class="stcj-bars-stage" role="group" aria-label="悬浮条实样预览">
        <div class="stcj-bars-track"></div>
      </div>
      <div class="stcj-bars-inspector">
        <div class="stcj-bars-caption"><b>实样编辑</b><span class="stcj-bars-summary"></span></div>
        <p class="stcj-settings-note">点选预览按钮后调整位置，也可直接拖动排序。预览始终展开，不执行动作。</p>
        <div class="stcj-bars-selection">
          <strong class="stcj-bars-label" aria-live="polite"></strong>
          <div class="stcj-bars-move">
            <button type="button" class="stcj-bars-icon" title="选择图标" aria-label="选择图标"></button>
            <select id="stcj-toolbar-position" aria-label="移动到指定位置"></select>
            <button type="button" data-step="-1" aria-label="向前移动一位"></button>
            <button type="button" data-step="1" aria-label="向后移动一位"></button>
          </div>
          <button type="button" class="stcj-bars-remove">从本条移除</button>
        </div>
        <div class="stcj-bars-caption"><b>添加按钮</b><span class="stcj-bars-insert-hint"></span></div>
        <input type="search" class="text_pole stcj-button-search" placeholder="搜索按钮" aria-label="搜索可添加按钮">
        <div class="stcj-bars-palette"></div>
        <p class="stcj-settings-note stcj-palette-empty" role="status" hidden>没有匹配的按钮，试试其他关键词。</p>
      </div>
    </div>`;

  const find = selector => host.querySelector(selector);
  const count = find('#stcj-toolbar-count');
  const barTabs = host.querySelectorAll('[data-toolbar-index]');
  const directions = host.querySelectorAll('[data-orientation]');
  const grip = find('#stcj-toolbar-drag');
  const stage = find('.stcj-bars-stage');
  const track = find('.stcj-bars-track');
  const label = find('.stcj-bars-label');
  const iconButton = find('.stcj-bars-icon');
  iconButton.onclick = () => {
    const item = shown.find(b => b.id === selected);
    if (!item) return;
    pickIcon(item, '跟随按钮（默认）', iconId => {
      const latest = getButtonSettings(index);
      const target = latest.find(b => b.id === item.id);
      if (!target) return;
      if (iconId) target.iconId = iconId; else delete target.iconId;
      buttons = latest;
      saveButtons(iconId ? '已修改图标' : '已恢复默认图标');
    }, '选择悬浮条按钮图标');
  };
  const palette = find('.stcj-bars-palette');
  const search = find('.stcj-button-search');
  function filterButtons() {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    for (const button of palette.children) {
      button.hidden = !button.textContent.toLowerCase().includes(query);
      if (!button.hidden) matches++;
    }
    find('.stcj-palette-empty').hidden = matches > 0;
  }
  search.addEventListener('input', filterButtons);
  const position = find('#stcj-toolbar-position');
  const earlier = find('[data-step="-1"]'), later = find('[data-step="1"]');
  const remove = find('.stcj-bars-remove');
  let index = 0, selected = null, bar, dragged, target;
  let buttons = [], shown = [];

  function syncScale() {
    bar.style.setProperty('--stcj-scale', String(getRootScalePercent() / 100));
  }

  // Reveal the selection within this scrollport only, never scroll the dialog or the chat.
  function select(id, focus = false) {
    selected = id;
    iconButton.disabled = !id;
    iconButton.replaceChildren();
    const at = shown.findIndex(b => b.id === id);
    position.value = String(at);
    earlier.disabled = at < 1;
    later.disabled = at < 0 || at === shown.length - 1;
    remove.disabled = position.disabled = at < 0;
    label.textContent = id ? getButtonLabel(id) : '请先添加一个按钮';
    bar.querySelector('[aria-pressed="true"][data-button-id]')?.setAttribute('aria-pressed', 'false');
    const current = id && bar.querySelector(`[data-button-id="${CSS.escape(id)}"]`);
    if (!current) return;
    const glyph = current.querySelector('.stcj-bar-override') || current.querySelector('svg, i, .stcj-floor-mark');
    iconButton.append(glyph?.cloneNode(true) || '✎');
    current.setAttribute('aria-pressed', 'true');
    if (focus) current.focus({ preventScroll: true });
    const bounds = stage.getBoundingClientRect(), item = current.getBoundingClientRect();
    if (item.top < bounds.top + 8) stage.scrollTop += item.top - bounds.top - 8;
    else if (item.bottom > bounds.bottom - 8) stage.scrollTop += item.bottom - bounds.bottom + 8;
    if (item.left < bounds.left + 8) stage.scrollLeft += item.left - bounds.left - 8;
    else if (item.right > bounds.right - 8) stage.scrollLeft += item.right - bounds.right + 8;
  }

  function refresh(focus = false) {
    endDrag();
    const total = getToolbarCount();
    index = Math.min(index, total - 1);
    count.value = String(total);
    barTabs.forEach((tab, i) => {
      tab.hidden = i >= total;
      tab.setAttribute('aria-pressed', String(i === index));
    });
    const { orientation, dragHandle } = getBar(index);
    host.dataset.direction = orientation;
    directions.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.orientation === orientation)));
    grip.checked = dragHandle;
    const vertical = orientation === 'vertical';
    earlier.textContent = vertical ? '↑' : '←';
    later.textContent = vertical ? '↓' : '→';

    buttons = getButtonSettings(index).slice().sort((a, b) => a.order - b.order);
    shown = [];
    palette.replaceChildren();
    position.replaceChildren();
    for (const button of buttons) {
      const { id, enabled } = button;
      const available = isButtonAvailable(id);
      const name = getButtonLabel(id);
      if (enabled && available) {
        const option = document.createElement('option');
        option.value = String(shown.length);
        option.textContent = `${shown.length + 1} · ${name}`;
        position.append(option);
        shown.push(button);
      } else if (!id.startsWith('qr:') && !id.startsWith('script:')) {
        const add = document.createElement('button');
        add.type = 'button'; add.dataset.addButton = id; add.disabled = !available;
        add.textContent = available ? name : `${name} · 未检测到扩展`;
        if (id === 'openRadial') add.title = '请先在「触发与安全」启用快捷轮盘';
        if (available && id.startsWith('external:dom:')) {
          const group = document.createElement('span');
          group.className = 'stcj-picked-option';
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.title = '取消绑定：' + name;
          cancel.setAttribute('aria-label', cancel.title);
          cancel.textContent = '×';
          cancel.onclick = () => removePicked(id.slice('external:'.length));
          group.append(add, cancel);
          palette.append(group);
        } else palette.append(add);
      }
    }
    find('.stcj-bars-summary').textContent = `条 ${index + 1} · ${shown.length} 个按钮`;
    find('.stcj-bars-insert-hint').textContent = shown.length ? '插在选中项之后' : '点按添加';
    const wheel = palette.querySelector('[data-add-button="openRadial"]');
    if (wheel) wheel.after(qrTrigger, scriptTrigger);
    else palette.append(qrTrigger, scriptTrigger);
    filterButtons();

    bar = createToolbarPreview(index);
    syncScale();
    for (const node of bar.querySelectorAll('[data-button-id]')) {
      const id = node.dataset.buttonId;
      // Runtime groups (e.g. favorites) are a single editable item, including nested icons.
      node.setAttribute('role', 'button');
      node.title = getButtonLabel(id);
      node.setAttribute('aria-label', node.title);
      node.setAttribute('aria-pressed', 'false');
      // Keep a saved extension-dependent choice intact while the provider is unavailable.
      if (!shown.some(b => b.id === id)) {
        node.hidden = true;
        continue;
      }
      node.removeAttribute('disabled');
      node.draggable = true;
      node.tabIndex = 0;
      node.querySelectorAll('button, [tabindex]').forEach(child => { child.tabIndex = -1; });
    }
    track.replaceChildren(bar);
    select(shown.some(b => b.id === selected) ? selected : shown[0]?.id ?? null, focus);
  }

  function notify(message) {
    status.textContent = `悬浮条 ${index + 1} · ${message}`;
  }

  // Move in the full list, but use visible button positions for all editor operations.
  function saveButtons(message, focus) {
    persistButtons(buttons.map((b, order) => ({ ...b, order })), index);
    refresh(focus);
    notify(message);
  }
  function move(from, to, focus = false) {
    const item = shown.find(b => b.id === from);
    if (!item || !shown[to] || shown[to] === item) return;
    const destination = buttons.indexOf(shown[to]);
    buttons.splice(buttons.indexOf(item), 1);
    buttons.splice(destination, 0, item);
    selected = from;
    saveButtons(`已将${getButtonLabel(from)}移至第 ${to + 1} 位`, focus);
  }
  function step(delta, focus = false) {
    move(selected, shown.findIndex(b => b.id === selected) + delta, focus);
  }
  function update(patch) {
    updateToolbar(index, patch);
    refresh();
    notify('已保存布局');
  }
  function switchBar(next) {
    index = next;
    selected = null;
    stage.scrollTop = stage.scrollLeft = 0;
    refresh();
    notify('正在编辑');
  }
  count.addEventListener('change', () => {
    const total = Number(count.value);
    const adding = total > getToolbarCount();
    setToolbarCount(total);
    switchBar(adding ? total - 1 : Math.min(index, total - 1));
  });
  barTabs.forEach((tab, i) => tab.addEventListener('click', () => { if (index !== i) switchBar(i); }));
  directions.forEach(tab => tab.addEventListener('click', () => {
    if (tab.dataset.orientation !== host.dataset.direction) update({ orientation: tab.dataset.orientation });
  }));
  grip.addEventListener('change', () => update({ dragHandle: grip.checked }));
  earlier.addEventListener('click', () => step(-1));
  later.addEventListener('click', () => step(1));
  position.addEventListener('change', () => move(selected, Number(position.value)));
  remove.addEventListener('click', () => {
    const at = shown.findIndex(b => b.id === selected);
    if (at < 0) return;
    const name = getButtonLabel(selected);
    buttons = buttons.map(b => b.id === selected ? { ...b, enabled: false } : b);
    selected = shown[at + 1]?.id ?? shown[at - 1]?.id ?? null;
    saveButtons(`已移除${name}`);
  });
  palette.addEventListener('click', event => {
    const add = event.target.closest('[data-add-button]');
    if (!add || add.disabled) return;
    addButton(add.dataset.addButton);
  });
  // Native popovers handle light dismissal, Escape and mutual exclusion outside the scrollport.
  function dropdown(title, panel) {
    panel.popover = 'auto';
    panel.classList.add('stcj-add-menu');
    panel.setAttribute('aria-label', title);
    host.append(panel);
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = title + ' ▾';
    trigger.popoverTargetElement = panel;
    panel.addEventListener('toggle', event => {
      if (event.newState !== 'open') return;
      panel.querySelector('input[type=search]')?.focus({ preventScroll: true });
      const rect = trigger.getBoundingClientRect();
      panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8)) + 'px';
      const above = innerHeight - rect.bottom < 275 && rect.top > innerHeight - rect.bottom;
      panel.style.top = above ? 'auto' : rect.bottom + 4 + 'px';
      panel.style.bottom = above ? innerHeight - rect.top + 4 + 'px' : 'auto';
      panel.style.maxHeight = Math.max(80, (above ? rect.top : innerHeight - rect.bottom) - 12) + 'px';
    });
    return trigger;
  }
  function choose(id, panel) {
    panel.hidePopover();
    if (shown.some(b => b.id === id)) return select(id, true);
    if (!buttons.some(b => b.id === id)) buttons.push({ id });
    addButton(id);
  }
  const picker = qrPicker(host, action => choose('qr:' + action.id, picker), '', true);
  const qrTrigger = dropdown('快捷回复 (QR)', picker);
  const scripts = document.createElement('div');
  scripts.innerHTML = '<input type="search" class="text_pole" placeholder="搜索脚本" aria-label="搜索脚本"><div class="stcj-script-options"></div>';
  const scriptTrigger = dropdown('脚本', scripts);
  const [query, list] = scripts.children;
  function filterScripts() {
    list.replaceChildren();
    for (const { id } of buttons) {
      if (!id.startsWith('script:') || !isButtonAvailable(id)) continue;
      const name = getButtonLabel(id).replace(/^脚本 · /, '');
      if (!name.toLowerCase().includes(query.value.trim().toLowerCase())) continue;
      const option = document.createElement('button');
      option.type = 'button'; option.textContent = name;
      option.onclick = () => choose(id, scripts);
      list.append(option);
    }
    if (!list.childElementCount) list.textContent = '没有匹配的脚本';
  }
  scripts.addEventListener('toggle', e => {
    if (e.newState === 'open') { query.value = ''; filterScripts(); }
  });
  query.oninput = filterScripts;
  function addButton(id) {
    const at = buttons.findIndex(b => b.id === id);
    if (at < 0) return;
    const [item] = buttons.splice(at, 1);
    const after = buttons.findIndex(b => b.id === selected) + 1;
    buttons.splice(after, 0, { ...item, enabled: true });
    selected = id;
    saveButtons(id === 'openRadial' ? '已添加「呼出轮盘」，请先在「触发与安全」启用快捷轮盘' : `已添加${getButtonLabel(id)}`);
  }

  const cell = event => event.target.closest('[data-button-id]');
  stage.addEventListener('click', event => {
    event.preventDefault();
    const item = cell(event);
    if (item) select(item.dataset.buttonId);
  });
  stage.addEventListener('keydown', event => {
    const item = cell(event);
    if (!item) return;
    const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!delta && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    select(item.dataset.buttonId);
    if (delta && event.altKey) step(delta, true);
    else if (delta) {
      const next = shown[shown.findIndex(b => b.id === selected) + delta];
      if (next) select(next.id, true);
    }
  });
  function mark(next) {
    if (target === next) return;
    target?.classList.remove('is-drop');
    target = next;
    target?.classList.add('is-drop');
  }
  function endDrag() { mark(null); dragged = null; }
  stage.addEventListener('dragstart', event => {
    dragged = cell(event);
    if (!dragged) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragged.dataset.buttonId);
  });
  stage.addEventListener('dragover', event => {
    if (!dragged) return;
    const next = cell(event);
    mark(next === dragged ? null : next);
    if (target) event.preventDefault();
  });
  stage.addEventListener('dragleave', event => { if (!stage.contains(event.relatedTarget)) mark(null); });
  stage.addEventListener('dragend', endDrag);
  stage.addEventListener('drop', event => {
    if (!dragged) return;
    event.preventDefault();
    const from = dragged.dataset.buttonId, to = cell(event)?.dataset.buttonId;
    endDrag();
    move(from, shown.findIndex(b => b.id === to));
  });

  return { refresh, syncScale };
}
