import { ICONS } from './constants.js';
import { devices, defaultRows } from './selection-layout.js';
import { mergeSchemeLibrary, SCHEME_LIMIT } from './scheme-store.js';

function ask(host, title, initial) {
  const dialog = document.createElement('dialog');
  dialog.className = 'stcj-selection-guard';
  dialog.innerHTML = '<form method="dialog"><p></p><input aria-label="方案名称" maxlength="40"><div class="stcj-selection-tools"><button value="ok">确定</button><button value="cancel" formnovalidate>取消</button></div></form>';
  dialog.querySelector('p').textContent = title;
  const input = dialog.querySelector('input');
  input.hidden = initial == null;
  input.value = initial ?? '';
  if (!input.hidden) { input.required = true; input.pattern = '.*\\S.*'; }
  else dialog.querySelector('button').textContent = '确认删除';
  host.append(dialog);
  dialog.showModal();
  if (!input.hidden) input.select();
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok' ? (input.hidden ? true : input.value.trim()) : null);
    };
  });
}

// Both settings pages operate on the same library. Never rebind a device before a successful file write.
export function selectionSchemeTools(host, { getLibrary, saveLibrary, getSettings, saveSettings, guard, lock, done, report, transfer, compact = false, snapshot }) {
  const summary = document.createElement('small');
  summary.className = 'stcj-settings-note';
  summary.style.cssText = 'flex-basis:100%;overflow-wrap:anywhere';
  const buttons = {};
  const group = document.createElement('div');
  group.className = 'stcj-scheme-ops';
  const picker = document.createElement('input');
  picker.type = 'file'; picker.accept = '.json,application/json'; picker.hidden = true;
  picker.onchange = async () => {
    const file = picker.files[0]; picker.value = '';
    if (!file) return;
    lock(true);
    try {
      const note = await transfer.importSchemes(await file.text(), true);
      done(id); report(note);
    } catch (error) { report(`未导入：${error.message}`); }
    finally { lock(false); }
  };
  const arrow = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16v5h16v-5M12 3v12${path}"/></svg>`;
  const icons = { 新建: ICONS.plus, 重命名: ICONS.pencil, 复制: ICONS.copy,
    导入: arrow('M7 10l5 5 5-5'), 导出: arrow('M7 8l5-5 5 5'), 删除: ICONS.trash };
  let id, device;
  for (const [op, svg] of Object.entries(icons)) {
    const b = document.createElement('button');
    b.type = 'button'; b.title = op; b.setAttribute('aria-label', op);
    if (compact) b.innerHTML = svg; else b.textContent = op;
    if (op === '导出') b.onclick = () => {
      const item = snapshot?.() || getLibrary().selections.find(s => s.id === id) || { label: '默认布局', rows: defaultRows() };
      report(transfer.exportSchemes({ selections: [item] }, `stcj-selection-${item.label}`));
    };
    else b.onclick = () => guard(() => op === '导入' ? picker.click() : run(op));
    group.append(b); buttons[op] = b;
  }
  host.append(group, summary, picker);
  async function run(op) {
    const selected = id, target = device;
    const library = getLibrary();
    const item = library.selections.find(s => s.id === selected);
    const settings = getSettings();
    const bound = Object.keys(devices).filter(d => settings[d].scheme === selected);
    const remove = op === '删除', rename = op === '重命名';
    const label = item?.label || '默认布局';
    const title = remove ? `删除「${label}」？${bound.length ? bound.map(d => devices[d]).join('、') + ' 将恢复默认布局。' : ''}`
      : rename ? '重命名方案' : `${op}方案并应用到${devices[target]}`;
    const value = await ask(host, title, remove ? null : rename ? label : op === '新建' ? '新方案' : `${label.slice(0, 35)} 副本`);
    if (!value) return;
    lock(true);
    try {
      if (JSON.stringify(getLibrary()) !== JSON.stringify(library)) throw new Error('方案已更新，请重试');
      let next = library, created;
      if (remove) library.selections = library.selections.filter(s => s.id !== selected);
      else if (rename) {
        if (library.selections.some(s => s.id !== selected && s.label === value)) throw new Error('名称已存在');
        item.label = value;
      } else {
        const rows = op === '复制' && item ? item.rows : defaultRows();
        const merged = mergeSchemeLibrary(library, { selections: [{ label: value, rows }] });
        if (!merged.added) throw new Error(`最多 ${SCHEME_LIMIT} 套方案`);
        next = merged.library; created = next.selections.at(-1).id;
      }
      await saveLibrary(next);
      const latest = getSettings();
      if (created) latest[target].scheme = created;
      if (remove) for (const d of bound) if (latest[d].scheme === selected) latest[d].scheme = '';
      if (!rename) saveSettings(latest);
      done(remove ? latest[target].scheme : created || selected);
      report(`已${op}方案`);
    } catch (error) { report(`未保存：${error.message}`); }
    finally { lock(false); }
  }
  return (library, selected, target) => {
    id = selected; device = target;
    const settings = getSettings();
    summary.textContent = Object.entries(devices).map(([d, label]) => {
      const key = settings[d].scheme;
      return `${label}：${key ? library.selections.find(s => s.id === key)?.label || '未找到' : '默认布局'}`;
    }).join('　·　');
    buttons['重命名'].disabled = buttons['删除'].disabled = !selected;
    buttons['新建'].disabled = buttons['复制'].disabled = library.selections.length >= SCHEME_LIMIT;
  };
}
