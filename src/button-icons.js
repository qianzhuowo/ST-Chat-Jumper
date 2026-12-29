// Only detached, locally constructed artwork is cached. No source nodes, markup,
// event handlers, URLs or image data are put into extension settings.
const artwork = new WeakMap();
const rendered = new WeakMap();
const ns = 'http://www.w3.org/2000/svg';
const shapes = new Set(['g','path','circle','ellipse','line','polygon','polyline','rect']);
const numbers = new Set(['x','y','x1','x2','y1','y2','cx','cy','width','height','r','rx','ry','stroke-width','stroke-miterlimit','opacity','fill-opacity','stroke-opacity']);
const rules = {
  viewBox: /^[\d.,+\seE-]+$/,
  d: /^[\d.,+\sMmLlHhVvCcSsQqTtAaZzeE-]+$/,
  points: /^[\d.,+\seE-]+$/,
  fill: /^(?:none|currentColor|transparent|#[a-f0-9]{3,8}|[a-z]{1,20}|rgba?\([\d.,%\s]+\))$/i,
  'stroke-linecap': /^(round|square|butt)$/,
  'stroke-linejoin': /^(round|miter|bevel)$/,
  'fill-rule': /^(evenodd|nonzero)$/,
  transform: /^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\([\d.,+\seE-]+\)\s*)+$/,
};
rules.stroke = rules.fill;

function copyDrawing(svg) {
  let nodes = 0, size = 0;
  function copy(el, depth) {
    if (++nodes > 48 || depth > 6 || el.namespaceURI !== ns) return null;
    const node = document.createElementNS(ns, el.localName);
    for (const {name,value} of el.attributes) {
      if (depth === 0 && (name === 'width' || name === 'height')) continue;
      if ((size += value.length) > 16000) return null;
      const rule = numbers.has(name) ? /^[-+\d.eE]+%?$/ : Object.hasOwn(rules,name) && rules[name];
      if (rule && rule.test(value)) node.setAttribute(name,value);
    }
    for (const child of el.children) {
      if (!shapes.has(child.localName)) continue;
      const part = copy(child,depth+1);
      if (!part) return null;
      node.append(part);
    }
    return node;
  }
  const result = copy(svg,0);
  if (!result?.querySelector('path[d],circle,ellipse,line,polygon,polyline,rect')) return null;
  if (!result.hasAttribute('viewBox')) {
    const w = parseFloat(svg.getAttribute('width')), h = parseFloat(svg.getAttribute('height'));
    result.setAttribute('viewBox',w > 0 && h > 0 ? '0 0 ' + w + ' ' + h : '0 0 24 24');
  }
  // Override the toolbar's built-in outline styling without copying foreign CSS.
  result.style.fill = result.getAttribute('fill') || 'currentColor';
  result.style.stroke = result.getAttribute('stroke') || 'none';
  result.style.strokeWidth = result.getAttribute('stroke-width') || '1';
  return result;
}

function fontIcon(el) {
  const style = [...el.classList].find(c => /^(?:fa[rsbld]?|fa-(?:solid|regular|brands|light|duotone|thin))$/.test(c));
  const glyph = [...el.classList].find(c => /^fa-[a-z0-9-]{1,60}$/.test(c) &&
    !/^fa-(solid|regular|brands|light|duotone|thin|spin|pulse|spinner|fw|beat|bounce|fade|flip|shake|rotate|border|xs|sm|lg|xl|[0-9]+x)$/.test(c));
  if (!glyph) return null;
  const span = document.createElement('span');
  span.classList.add(style || 'fa-solid',glyph);
  return span;
}

function thumbnail(img) {
  if (!img?.complete || !img.naturalWidth || !img.naturalHeight) return null;
  // Draw the already decoded icon. Never set src or load a remote resource.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const scale = 48 / Math.max(img.naturalWidth,img.naturalHeight);
  const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
  canvas.getContext('2d').drawImage(img,(48-w)/2,(48-h)/2,w,h);
  return canvas;
}

export function readArtwork(el) {
  if (!el) return null;
  try {
    const svg = el.querySelector('svg:not(.inline-drawer-icon svg,.qr--button-expander svg)');
    const drawing = svg && copyDrawing(svg);
    if (drawing) return drawing;
    const own = fontIcon(el);
    if (own) return own;
    for (const icon of el.querySelectorAll('[class*="fa-"]:not(.qr--hidden,.inline-drawer-icon,.qr--button-expander)')) {
      const font = fontIcon(icon);
      if (font) return font;
    }
    const image = thumbnail(el.querySelector('img:not(.avatar img)'));
    if (image) return image;
    const emoji = el.textContent.trim().slice(0,32).match(/^\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*/u);
    if (emoji) {
      const span = document.createElement('span');
      span.textContent = emoji[0];
      return span;
    }
  } catch { /* Unsupported source: keep the user's fallback. */ }
  return null;
}

export function rememberArtwork(panel, art) {
  if (panel && art) artwork.set(panel,art);
  else if (panel) artwork.delete(panel);
}
export function drawArtwork(host, art) {
  if (!art) return false;
  if (rendered.get(host) === art && host.firstChild?.classList.contains('stcj-original-icon')) return true;
  const copy = art.cloneNode(true);
  if (art.localName === 'canvas') copy.getContext('2d').drawImage(art,0,0);
  copy.classList.add('stcj-original-icon');
  copy.setAttribute('aria-hidden','true');
  host.replaceChildren(copy);
  rendered.set(host,art);
  return true;
}
export function drawPanelArtwork(host, panel) {
  return drawArtwork(host,artwork.get(panel));
}
