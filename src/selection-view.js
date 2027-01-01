import { createSectorIcon } from './radial-view.js';
import { defaultNames, refKey } from './selection-layout.js';
import { ICONS } from './constants.js';

export function selectionLabel(item, actionsByKey) {
  if (item.separator) return '分隔符';
  if (item.children) return item.name || '二级菜单';
  return actionsByKey.get(refKey(item))?.label || item.name || (item.type === 'script' ? '脚本已失效' : '动作已失效');
}

// One layout for live controls, draft preview and the expanded child strip.
// In the preview, row/cell identities belong to the draft, not the action id.
export function renderSelectionView(host, { rows, mode, actions, shortcutIcon, activate, edit, expanded }) {
  host.classList.add('stcj-selection-view');
  host.dataset.mode = mode;
  const actionsByKey = new Map(actions.map(a => [refKey(a), a]));
  function disabledReason(item) {
    if (!item || item.separator) return '';
    if (item.children) {
      const reasons = item.children.filter(child => !child.separator).map(disabledReason);
      if (reasons.some(reason => !reason)) return '';
      return new Set(reasons).size === 1 ? reasons[0] : '菜单内没有可用动作';
    }
    const action = actionsByKey.get(refKey(item));
    if (!action) return '请在设置中重新绑定';
    return action.disabled ? action.reason : '';
  }
  const tip = document.createElement('span');
  tip.className = 'stcj-selection-tip';
  tip.setAttribute('aria-hidden', 'true');
  tip.popover = 'manual';
  function hide() { if (tip.matches(':popover-open')) tip.hidePopover(); }
  function show(button, text) {
    tip.textContent = text;
    if (!tip.matches(':popover-open')) tip.showPopover();
    const rect = button.getBoundingClientRect();
    const view = window.visualViewport;
    const left = (view?.offsetLeft || 0) + 6, top = (view?.offsetTop || 0) + 6;
    const right = left + (view?.width || innerWidth) - 12;
    tip.style.maxWidth = `${Math.min(340, right - left)}px`;
    const { width, height } = tip.getBoundingClientRect();
    const area = host.getBoundingClientRect();
    const bottom = top + (view?.height || innerHeight) - 12;
    tip.style.left = `${Math.max(left, Math.min(right - width, rect.left + (rect.width - width) / 2))}px`;
    const above = area.top - height - 8, below = area.bottom + 8;
    const useBelow = below + height <= bottom && (host.dataset.placement === 'below' || above < top);
    tip.style.top = `${useBelow ? below : Math.max(top, above)}px`;
  }
  function renderRow(row, index, parent = null) {
    const line = document.createElement('div');
    line.className = 'stcj-selection-row';
    if (parent) line.classList.add('is-child');
    if (row.line) line.classList.add('has-line');
    line.dataset.row = index;
    line.onscroll = hide;
    if (edit) {
      if (edit.row === index && !parent) line.classList.add('is-current');
      line.onclick = () => activate(null, index, parent);
      if (!row.items.length && index !== rows.length - 1) line.dataset.empty = '空行 · 点此添加';
    }
    function add(item, i) {
      if (item?.separator && !edit) {
        const divider = document.createElement('span'); divider.className = 'stcj-selection-divider';
        divider.setAttribute('role', 'separator'); line.append(divider); return;
      }
      const full = item ? selectionLabel(item, actionsByKey) : '更多';
      const label = (item && !item.children && actionsByKey.get(refKey(item))?.useFullLabel) ? full : item?.name || (item?.type === 'plugin' && defaultNames[item.id]) || full;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'stcj-selection-cell';
      const reason = disabledReason(item);
      const hint = reason ? `${full} · ${reason}` : full;
      b.setAttribute('aria-label', item?.name && label !== full ? `${label} · ${hint}` : hint);
      if (item) {
        b.dataset.cell = i;
        if (item.separator) b.classList.add('is-separator');
        else {
          if (item.children && !item.iconId) b.innerHTML = ICONS.folder;
          else {
            const glyph = createSectorIcon({ action: item, iconId: item.iconId }, shortcutIcon);
            b.append(glyph || '·');
          }
          if (reason) {
            b.classList.add('is-unavailable'); b.disabled = !edit;
          }
        }
        if (item.children) b.setAttribute('aria-expanded', String(item === expanded));
        if (edit) b.setAttribute('aria-pressed', String(edit.item === item));
      } else {
        b.classList.add('is-more'); b.innerHTML = ICONS.more; b.disabled = !!edit;
      }
      if (mode === 'text' && !item?.separator) {
        const text = document.createElement('span'); text.className = 'stcj-selection-caption'; text.textContent = label; b.append(text);
      }
      b.onpointerenter = e => {
        if (e.pointerType !== 'mouse' || e.buttons) return;
        const caption = b.querySelector('.stcj-selection-caption');
        if (reason || mode === 'hover' || (caption && (label !== full || caption.scrollWidth > caption.clientWidth))) show(b, hint);
      };
      b.onpointerleave = b.onblur = hide;
      b.onfocus = () => { if (b.matches(':focus-visible')) show(b, hint); };
      b.onclick = e => { e.stopPropagation(); hide(); activate(item, index, parent, e); };
      line.append(b);
    }
    row.items.forEach(add);
    if (!parent && index === rows.length - 1) add(null);
    host.append(line);
    if (expanded?.children && row.items.includes(expanded)) renderRow({ items: expanded.children }, index, expanded);
  }
  host.replaceChildren();
  rows.forEach((row, index) => renderRow(row, index));
  host.append(tip);
}
