import { ACTION_TYPES } from './action-catalog.js';
import { listQuickReplies, resolveQr } from './quick-replies.js';

// Candidates carry their original identity. Filtering never calls a provider.
export function openActionSearch(parent, { title, source = '', actions, onPick }) {
  const panel = document.createElement('dialog');
  panel.className = 'stcj-action-search';
  panel.setAttribute('aria-label', title);
  panel.innerHTML = `<header><strong></strong><button type="button" aria-label="关闭动作选择器">×</button></header>
    <div class="stcj-search-controls"><input type="search" placeholder="搜索名称、来源或 ID" aria-label="搜索动作" autofocus>
    <button type="button">清空</button></div>
    <div class="stcj-search-controls"><select aria-label="动作来源"></select><select aria-label="快速回复集" hidden></select></div>
    <small role="status"></small><div class="stcj-search-results"></div>`;
  const [close, clear] = panel.querySelectorAll('button');
  const [kind, sets] = panel.querySelectorAll('select');
  const input = panel.querySelector('input');
  const status = panel.querySelector('small');
  const list = panel.lastElementChild;
  panel.querySelector('strong').textContent = title;
  kind.add(new Option('全部来源', ''));
  for (const [id, info] of Object.entries(ACTION_TYPES)) {
    if (id !== 'empty') kind.add(new Option(info.label, id));
  }
  kind.value = source;
  sets.add(new Option('全部回复集'));
  sets.add(new Option('当前页面'));
  for (const name of globalThis.quickReplyApi?.listSets?.() ?? []) sets.add(new Option(name, name));
  if (source === 'qr') sets.selectedIndex = 1;

  const names = new Map();
  for (const action of actions) names.set(action.label, (names.get(action.label) || 0) + 1);
  const rank = action => action.disabled ? 2 : action.selected ? 1 : 0;
  const rows = [...actions].sort((a, b) => rank(a) - rank(b)).map(action => {
    const { type, id, label, selected, disabled } = action;
    const origin = type === 'external' && id.startsWith('dom:') ? '第三方按钮 · 拾取' : ACTION_TYPES[type]?.label ?? type;
    const row = document.createElement('button');
    row.type = 'button';
    row.disabled = !!disabled;
    const name = document.createElement('span');
    name.textContent = label;
    const detail = document.createElement('small');
    detail.textContent = names.get(label) > 1 ? `${origin} · ${id}` : origin;
    row.append(name, detail);
    if (disabled || selected) {
      const badge = document.createElement('span');
      badge.className = 'stcj-status-pill';
      badge.textContent = disabled ? '不可用' : selected;
      if (disabled) badge.dataset.state = 'unavailable';
      row.append(badge);
    }
    row.onclick = () => {
      const current = type === 'qr' ? resolveQr(id) : action;
      if (!current) {
        row.disabled = true;
        status.textContent = '该快捷回复已失效，请重新打开选择器。';
        return;
      }
      panel.close();
      onPick(current);
    };
    list.append(row);
    return { row, type, id, text: `${label} ${origin} ${id}`.toLowerCase() };
  });
  let qrIds;
  function filter() {
    const words = input.value.trim().toLowerCase().split(/\s+/);
    let count = 0;
    for (const entry of rows) {
      const match = (!kind.value || kind.value === entry.type) && (!qrIds || qrIds.has(entry.id)) && words.every(word => entry.text.includes(word));
      entry.row.hidden = !match;
      if (match) count++;
    }
    list.scrollTop = 0;
    status.textContent = count ? `${count} 项 · ↑↓ 选择，Enter 确认` : '没有匹配的动作，请更换来源或清空搜索。';
  }
  function changeSource() {
    sets.hidden = kind.value !== 'qr';
    qrIds = sets.hidden || !sets.selectedIndex ? null : new Set(listQuickReplies(sets.selectedIndex === 1 ? null : sets.value).map(a => a.id));
    filter();
  }
  kind.onchange = sets.onchange = changeSource;
  input.oninput = filter;
  clear.onclick = () => { input.value = ''; kind.value = ''; sets.selectedIndex = 0; changeSource(); input.focus(); };
  close.onclick = () => panel.close();
  panel.onclose = () => panel.remove();
  panel.onkeydown = event => {
    if (event.isComposing || (event.target !== input && !list.contains(event.target))) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      panel.close();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return;
    if (event.key === 'Enter' && event.target !== input) return;
    event.preventDefault();
    const options = [...list.querySelectorAll('button:not([hidden]):enabled')];
    if (!options.length) return;
    if (event.key === 'Enter') return options[0].click();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const index = event.target === input && delta < 0 ? 0 : options.indexOf(event.target);
    options[(index + delta + options.length) % options.length].focus();
  };
  changeSource();
  parent.append(panel);
  panel.showModal();
}
