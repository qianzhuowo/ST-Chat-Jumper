import { selectionSchemeTools } from './selection-schemes.js';
import { openActionSearch } from './action-search.js';
import { SCHEME_LIMIT, mergeSchemeLibrary } from './scheme-store.js';
import { currentDevice, devices, modes, defaultRows, selectionRows, refKey, normalizeRows } from './selection-layout.js';
import { renderSelectionView, selectionLabel } from './selection-view.js';

// A draft edits one device binding and one layout. Merely browsing a scheme
// never publishes it; explicit library operations and enable changes commit immediately.
export function createSelectionEditor(page, { transfer, getSettings, saveSettings, getLibrary, loadLibrary, saveLibrary,
  libraryStatus, loadIcons, candidates, shortcutIcon, pickIcon }) {
  page.innerHTML = `<div class="stcj-selection-heading">
      <h2>选区工具栏</h2><div class="stcj-segment" role="group" aria-label="显示模式"></div>
      <div class="stcj-selection-options">
        <label>在编辑框起效<input type="checkbox" data-pref="inEditor"></label>
        <label title="立即启用或关闭，不保存草稿">启用<input type="checkbox" data-pref="enabled" aria-label="启用选区工具栏"></label>
      </div>
    </div>
    <div class="stcj-selection-board stcj-config-card">
      <div class="stcj-selection-tools"><div class="stcj-segment" role="group" aria-label="编辑设备"></div>
        <select aria-label="选区工具栏方案"></select></div>
      <p class="stcj-settings-note" data-note></p>
      <div class="stcj-selection-stage"><div class="stcj-selection-preview" role="group" aria-label="选区工具栏预览"></div></div>
      <p class="stcj-settings-note">点选按钮或行，拖动调整位置。预览不执行动作，末尾「更多」自动保留。</p>
      <div class="stcj-selection-tools" data-items></div>
      <div class="stcj-selection-detail"></div>
      <div class="stcj-selection-tools" data-rows></div>
    </div>
    <div class="stcj-selection-tools stcj-selection-save">
      <button type="button" data-reset>恢复默认</button><button type="button" data-undo>撤回</button>
      <span role="status"></span><button type="button" data-save>保存</button>
    </div>`;
  const q = s => page.querySelector(s);
  const [modeBar, deviceBar] = page.querySelectorAll('.stcj-segment');
  const scheme = q('select'), preview = q('.stcj-selection-preview');
  const board = q('.stcj-selection-board'), detail = q('.stcj-selection-detail');
  const note = q('[data-note]'), status = q('[role=status]');
  const footer = document.getElementById('stcj-settings-save-state');
  let device, draft, original, library, actions, cursor, history, busy = false, session = 0;
  const dirty = () => !!draft && original !== JSON.stringify(draft);
  const profile = () => getSettings()[device];
  const sibling = () => device === 'pc' ? 'mobile' : 'pc';
  const row = () => draft.rows[cursor.row];
  const list = () => cursor.child == null ? row().items : row().items[cursor.index].children;
  const index = () => cursor.child ?? cursor.index;
  const choose = (r, i = -1, child = null) => { cursor = { row: r, index: i, child }; };
  function button(parent, text, fn, disabled = false) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
    b.disabled = disabled; b.onclick = fn; parent.append(b); return b;
  }
  function segment(host, options, select) {
    for (const [id, label] of Object.entries(options)) button(host, label, () => select(id)).value = id;
  }
  function mark(host, id) {
    for (const b of host.children) b.setAttribute('aria-pressed', String(b.value === id));
  }
  function report(text = '') {
    status.textContent = text || (dirty() ? '未保存' : '已同步');
    footer.textContent = busy ? '处理中…' : dirty() ? '选区工具栏 · 有未保存修改' : '启用即时生效 · 布局与模式请点保存';
    q('[data-undo]').disabled = busy || !history?.length;
    q('[data-save]').disabled = busy || !dirty();
    q('[data-reset]').disabled = busy || !draft;
    for (const box of page.querySelectorAll('[data-pref]')) box.disabled = busy || !draft;
    modeBar.inert = board.inert = busy || !draft;
  }
  function change(fn) {
    const before = structuredClone({ draft, cursor });
    fn();
    if (JSON.stringify(before.draft) !== JSON.stringify(draft)) {
      history.push(before); if (history.length > 60) history.shift();
    }
    render();
  }
  function reset(id = profile().scheme) {
    library = getLibrary(); history = []; choose(0);
    const rows = selectionRows(library, id);
    if (!rows) id = '';
    draft = { id, mode: profile().mode, rows: rows ? structuredClone(rows) : defaultRows() };
    original = JSON.stringify({ id: profile().scheme, mode: profile().mode, rows: selectionRows(library, profile().scheme) });
    render();
    if (!rows) report('原方案不存在，请重新选择后保存');
  }
  function guard(proceed) {
    if (busy && draft) return;
    if (!dirty()) return proceed();
    const dialog = document.createElement('dialog');
    dialog.className = 'stcj-selection-guard';
    dialog.setAttribute('aria-label', '未保存修改');
    dialog.innerHTML = '<p>选区工具栏有未保存修改。要放弃这些修改吗？</p>';
    button(dialog, '继续编辑', () => dialog.close());
    button(dialog, '放弃修改', () => { dialog.close(); proceed(); });
    dialog.onclose = () => dialog.remove();
    page.append(dialog); dialog.showModal();
  }
  function leave(proceed) {
    guard(() => {
      session++; busy = false; draft = null; history = [];
      footer.textContent = '自动保存'; proceed();
    });
  }
  async function open() {
    const token = ++session;
    device = currentDevice(); draft = null;
    for (const box of page.querySelectorAll('[data-pref]')) {
      const key = box.dataset.pref;
      box.checked = getSettings()[key];
      box.onchange = () => saveSettings({ ...getSettings(), [key]: box.checked });
    }
    busy = true; report('读取方案…');
    if (!libraryStatus().loaded || libraryStatus().error) await loadLibrary(!!libraryStatus().error);
    if (session !== token) return;
    busy = false;
    if (!libraryStatus().loaded) { report(libraryStatus().error || '读取方案失败'); return; }
    reset();
    await loadIcons();
    if (session === token && draft) renderPreview();
  }
  segment(deviceBar, devices, id => { if (device !== id) guard(() => { device = id; reset(); }); });
  segment(modeBar, modes, mode => change(() => { draft.mode = mode; }));
  scheme.onchange = () => {
    const next = scheme.value;
    scheme.value = draft.id;
    guard(() => reset(next));
  };
  q('[data-reset]').onclick = () => change(() => {
    draft.rows = defaultRows(); draft.mode = device === 'pc' ? 'text' : 'icon'; choose(0);
  });
  q('[data-undo]').onclick = () => { ({ draft, cursor } = history.pop()); render(); };
  const manage = selectionSchemeTools(scheme.parentElement, {
    getLibrary, saveLibrary, getSettings, saveSettings, guard, done: reset, report, transfer, compact: true,
    snapshot: () => ({ label: scheme.selectedOptions[0].text, rows: normalizeRows(draft.rows) }),
    lock: value => { busy = value; report(value ? '保存中…' : status.textContent); },
  });
  q('[data-save]').onclick = async () => {
    busy = true; report('保存中…');
    try {
      let latest = getLibrary();
      let id = draft.id;
      const rows = normalizeRows(draft.rows);
      const existing = latest.selections.find(s => s.id === id);
      if (id && (!existing || JSON.stringify(existing.rows) !== JSON.stringify(selectionRows(library, id)))) {
        throw new Error('方案已在其他位置变更，请复制为新方案或重新打开');
      }
      const changed = JSON.stringify(rows) !== JSON.stringify(selectionRows(latest, id));
      if (!id && changed) {
        const item = { label: '我的选区工具栏', rows };
        const merged = mergeSchemeLibrary(latest, { selections: [item] });
        if (!merged.added) throw new Error(`选区方案已达 ${SCHEME_LIMIT} 套上限`);
        latest = merged.library; id = latest.selections.at(-1).id;
      } else if (changed) existing.rows = rows;
      if (changed) await saveLibrary(latest);
      saveSettings({ ...getSettings(), [device]: { scheme: id, mode: draft.mode } });
      reset(); report('已保存');
    } catch (error) { report(`未保存：${error.message}`); }
    finally { busy = false; report(status.textContent); }
  };
  function renderPreview() {
    const scroll = [...preview.querySelectorAll('.stcj-selection-row:not(.is-child)')].map(line => line.scrollLeft);
    const parent = row().items[cursor.index];
    const item = list()[index()];
    renderSelectionView(preview, { rows: draft.rows, mode: draft.mode, actions, shortcutIcon, expanded: parent,
      edit: { row: cursor.row, item }, activate(ref, r, group) {
        if (group) choose(r, draft.rows[r].items.indexOf(group), group.children.indexOf(ref));
        else choose(r, draft.rows[r].items.indexOf(ref));
        render();
      } });
    for (const line of preview.querySelectorAll('.stcj-selection-row:not(.is-child)')) line.scrollLeft = scroll[line.dataset.row] || 0;
    const selected = preview.querySelector('[aria-pressed=true]');
    if (selected) {
      const line = selected.parentElement;
      const rect = selected.getBoundingClientRect(), area = line.getBoundingClientRect();
      if (rect.right > area.right) line.scrollLeft += rect.right - area.right;
      else if (rect.left < area.left) line.scrollLeft += rect.left - area.left;
    }
  }
  function search(target, title, onPick) {
    const used = new Set(target.map(refKey));
    openActionSearch(page, { title, selectionFirst: true, actions: actions.map(a => ({ ...a, selected: used.has(refKey(a)) ? '本行已有' : undefined })),
      onPick: ({ type, id }) => change(() => onPick({ type, id })) });
  }
  function move(r, i) {
    const source = list(), at = index();
    const target = cursor.child == null ? draft.rows[r].items : source;
    change(() => {
      const [item] = source.splice(at, 1);
      target.splice(i, 0, item);
      if (cursor.child == null) choose(r, i); else cursor.child = i;
    });
  }
  function render() {
    actions = candidates();
    mark(modeBar, draft.mode); mark(deviceBar, device);
    scheme.replaceChildren(new Option('默认布局', ''));
    for (const s of library.selections) scheme.add(new Option(s.label, s.id));
    scheme.value = draft.id;
    manage(library, draft.id, device);
    note.textContent = draft.id && getSettings()[sibling()].scheme === draft.id
      ? 'PC 和手机共用此方案。保存布局会同时影响两端，可先复制为独立方案。显示模式各自独立。'
      : draft.id ? '保存会更新所选方案。导出包含当前预览布局。' : '修改默认布局并保存，会创建独立方案。';
    renderPreview();
    const r = cursor.row, rows = draft.rows, cells = row().items;
    const rowTools = q('[data-rows]'); rowTools.replaceChildren();
    const select = document.createElement('select'); select.setAttribute('aria-label', '编辑行');
    rows.forEach((_, i) => select.add(new Option(`第 ${i + 1} 行`, i)));
    select.value = r; select.onchange = () => { choose(Number(select.value)); render(); }; rowTools.append(select);
    button(rowTools, '＋ 行', () => change(() => { rows.splice(r + 1, 0, { items: [] }); choose(r + 1); }));
    button(rowTools, '删除行', () => change(() => { rows.splice(r, 1); delete rows[0].line; choose(Math.max(0, r - 1)); }), rows.length === 1);
    button(rowTools, '行间分隔线', () => change(() => { if (row().line) delete row().line; else row().line = true; }), !r)
      .setAttribute('aria-pressed', String(!!row().line));
    const tools = q('[data-items]'); tools.replaceChildren();
    button(tools, '＋ 添加动作', () => search(cells, '添加选区动作', item => choose(r, cells.push(item) - 1))).className = 'stcj-search-launch';
    button(tools, '＋ 分隔符', () => change(() => choose(r, cells.push({ separator: true }) - 1)));
    detail.replaceChildren();
    const items = list(), i = index(), item = items[i], parent = cells[cursor.index];
    if (item) {
      const line = document.createElement('div'); line.className = 'stcj-selection-tools'; detail.append(line);
      const name = selectionLabel(item, new Map(actions.map(a => [refKey(a), a])));
      const title = document.createElement('strong'); title.textContent = `${cursor.child != null ? '子动作 · ' : ''}${name}`; detail.prepend(title);
      if (!item.separator) {
        const input = document.createElement('input'); input.placeholder = item.children ? '菜单名称' : '自定义短名'; input.maxLength = 40;
        input.setAttribute('aria-label', input.placeholder); input.value = item.name || ''; line.append(input);
        let editing = false;
        input.oninput = () => {
          if (!editing) { history.push(structuredClone({ draft, cursor })); editing = true; }
          if (input.value.trim()) item.name = input.value.trim(); else delete item.name;
          if (item.children) title.textContent = item.name || '二级菜单';
          renderPreview(); report();
        };
        button(line, '更换图标', () => pickIcon(item, item.children ? '菜单图标（默认）' : '跟随动作（默认）', id => change(() => {
          if (id) item.iconId = id; else delete item.iconId;
        }), '选择选区工具栏图标'));
        if (!item.children) button(line, '更换动作', () => search(items, '更换选区动作', ref => Object.assign(item, ref)));
      }
      const adjust = document.createElement('div'); adjust.className = 'stcj-selection-tools stcj-selection-adjust'; detail.append(adjust);
      button(adjust, '左移', () => move(r, i - 1), !i);
      button(adjust, '右移', () => move(r, i + 1), i === items.length - 1);
      if (cursor.child == null) {
        button(adjust, '上一行', () => move(r - 1, rows[r - 1].items.length), !r);
        button(adjust, '下一行', () => move(r + 1, rows[r + 1].items.length), r === rows.length - 1);
      }
      button(adjust, '移除', () => change(() => {
        items.splice(i, 1);
        if (cursor.child != null) { if (!items.length) { cells.splice(cursor.index, 1); choose(r); } cursor.child = null; }
        else choose(r, Math.min(i, items.length - 1));
      }));
    }
    if (parent && !parent.separator) {
      const sub = document.createElement('div'); sub.className = 'stcj-selection-tools'; detail.append(sub);
      button(sub, '＋ 子动作', () => search(parent.children || [], '添加二级菜单动作', ref => {
        if (parent.children) cursor.child = parent.children.push(ref) - 1;
        else cells[cursor.index] = { children: [ref] };
      }));
      if (cursor.child != null) button(sub, '编辑父菜单', () => { cursor.child = null; render(); });
      const explain = document.createElement('small'); explain.textContent = parent.children ? '父按钮只展开。移除最后一个子动作会移除菜单。' : '添加后转换为菜单，原动作将移除。'; sub.append(explain);
    }
    report();
  }
  // Pointer capture makes dragging work with mouse and touch; action ids may repeat.
  let drag;
  preview.onpointerdown = event => {
    const b = event.target.closest('[data-cell]');
    if (!b || event.button !== 0 || !event.isPrimary) return;
    const line = b.parentElement;
    drag = { b, line, x: event.clientX, y: event.clientY, id: event.pointerId };
    b.setPointerCapture(event.pointerId);
  };
  preview.onpointermove = event => {
    if (!drag || drag.id !== event.pointerId || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.b.classList.add('is-dragging');
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const line = hit?.closest('.stcj-selection-row');
    drag.target?.classList.remove('is-drop'); drag.target = null;
    if (!line || !preview.contains(line) || (line !== drag.line && (line.classList.contains('is-child') || drag.line.classList.contains('is-child')))) return;
    drag.target = hit.closest('[data-cell]') || line; drag.target.classList.add('is-drop');
  };
  function stopDrag() {
    drag?.target?.classList.remove('is-drop'); drag?.b.classList.remove('is-dragging'); drag = null;
  }
  preview.onpointercancel = preview.onlostpointercapture = stopDrag;
  preview.onpointerup = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const { b, line, target } = drag; stopDrag();
    if (!target || target === b) return;
    const r = Number(line.dataset.row), to = Number(target.closest('[data-row]').dataset.row);
    const child = line.classList.contains('is-child');
    if (child) choose(r, cursor.index, Number(b.dataset.cell)); else choose(r, Number(b.dataset.cell));
    const dest = child ? list() : draft.rows[to].items;
    move(to, target.hasAttribute('data-cell') ? Number(target.dataset.cell) : dest.length - Number(dest === list()));
  };
  // A library id change must also reach the open draft and its undo snapshots.
  function updateRefs(transform) {
    if (!draft) return;
    const base = JSON.parse(original);
    const selections = [base, draft, ...history.map(entry => entry.draft), ...library.selections];
    if (transform({ selections })) {
      original = JSON.stringify(base);
      render();
    }
  }
  return { open, leave, updateRefs, refresh() { if (draft && !busy) render(); } };
}
