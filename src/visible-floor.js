function viewport(scroll) {
  const rect = scroll.getBoundingClientRect();
  const visual = window.visualViewport;
  const top = visual?.offsetTop || 0;
  const bottom = top + (visual?.height || window.innerHeight || rect.bottom);
  const scale = scroll.offsetHeight && rect.height ? rect.height / scroll.offsetHeight : 1;
  const inner = rect.top + (scroll.clientTop || 0) * scale;
  const end = scroll.clientHeight ? inner + scroll.clientHeight * scale : rect.bottom;
  return { top: Math.max(top, inner), bottom: Math.min(bottom, end), scale };
}

// Ordered direct children include virtual spacers and the "load more" control.
// Find the first intersecting child, then measure only the exposed slice.
// Skip zero-size children without assuming that their (0,0) is a scroll position.
function firstVisible(rows, top) {
  let low = 0, high = rows.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    let i = mid, box;
    for (; i < high; i++) {
      box = rows[i].getBoundingClientRect();
      if (box.bottom > box.top) break;
    }
    if (i === high || box.bottom > top) high = mid;
    else low = i + 1;
  }
  return low;
}

export function measureReadingFloor(chat, scroll, explicitRow = null) {
  if (!chat || !scroll) return null;
  const vp = viewport(scroll);
  if (!(vp.bottom > vp.top)) return null;
  if (explicitRow) {
    if (explicitRow.parentElement !== chat || !explicitRow.matches('.mes[mesid]')) return null;
    const box = explicitRow.getBoundingClientRect();
    return box.bottom > box.top ? { row: explicitRow, scroll, vp, box } : null;
  }
  const rows = chat.children;
  const center = (vp.top + vp.bottom) / 2;
  let best = null, centered = null;
  for (let i = firstVisible(rows, vp.top); i < rows.length; i++) {
    const row = rows[i], box = row.getBoundingClientRect();
    if (box.bottom <= box.top) continue;
    if (box.top >= vp.bottom) break;
    if (box.bottom <= vp.top || !row.matches('.mes[mesid]')) continue;
    const raw = row.getAttribute('mesid');
    if (!/^(0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(Number(raw))) continue;
    const start = Math.max(box.top, vp.top), end = Math.min(box.bottom, vp.bottom);
    const height = end - start;
    const candidate = { row, id: Number(raw), height, scroll, vp, box };
    if (!best || height > best.height) best = candidate;
    if (start <= center && center < end) centered = candidate;
  }
  // Compare against the global maximum, not a chain of pairwise near-ties.
  return centered && best.height - centered.height <= (vp.bottom - vp.top) * 0.05 ? centered : best;
}
