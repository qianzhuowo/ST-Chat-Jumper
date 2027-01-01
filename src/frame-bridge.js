// Chat input surface. Cards rendered by LittleWhiteBox / JS-Slash-Runner live in same-origin iframes
// inside a floor (`.mes[mesid]`); each is a separate document, so its input never reaches host-document
// listeners. Every chat gesture listener goes through `listenChatSurface`: it listens on the host document
// and on every accessible chat iframe document, mapping iframe events into host viewport coordinates and
// attributing them to the iframe element, which sits inside its floor like any other message content.
// `styleChatFrames` reaches the same frames for presentation that host CSS cannot apply (e.g. pin cursor).
export const requiredServices = [];

const CHAT_FRAME_SELECTOR = '#chat .mes[mesid] iframe';

/**
 * @typedef {object} SurfaceInput
 * @property {Event} event Original event; prevent/stop it directly.
 * @property {HTMLIFrameElement|null} frame Chat iframe the event came from, null for the host document.
 * @property {Element} target Host-document element: the iframe for frame events, else event.target.
 * @property {Element} innerTarget Element actually hit (inside the iframe for frame events).
 * @property {number} x Host viewport X (undefined for events without coordinates).
 * @property {number} y Host viewport Y.
 */

export function frameGeometry(frame) {
  const rect = frame.getBoundingClientRect();
  const sx = frame.offsetWidth ? rect.width / frame.offsetWidth : 1;
  const sy = frame.offsetHeight ? rect.height / frame.offsetHeight : 1;
  return { left: rect.left + frame.clientLeft * sx, top: rect.top + frame.clientTop * sy, sx, sy };
}

export function createFeature() {
  const subscriptions = new Set();
  /** @type {Map<HTMLIFrameElement, Document|null>} */
  const frames = new Map();
  let chat = null, observer = null;

  function isChatFrame(el) {
    return el?.tagName === 'IFRAME' && !!el.matches?.(CHAT_FRAME_SELECTOR);
  }

  function getChatFrames() {
    return [...(document.querySelectorAll?.(CHAT_FRAME_SELECTOR) || [])];
  }

  function surfaceInput(event, frame) {
    let x = event.clientX, y = event.clientY;
    if (frame && Number.isFinite(x) && Number.isFinite(y)) {
      const { left, top, sx, sy } = frameGeometry(frame);
      x = left + x * sx;
      y = top + y * sy;
    }
    return { event, frame, target: frame || event.target, innerTarget: event.target, x, y };
  }

  // A subscription binds to each surface document and returns its own cleanup.
  function mount(sub, doc, frame) { sub.cleanups.set(doc, sub.bind(doc, frame)); }

  function unmount(sub, doc) {
    const cleanup = sub.cleanups.get(doc);
    if (!cleanup) return;
    sub.cleanups.delete(doc);
    try { cleanup(); } catch { /* document already discarded */ }
  }

  // A srcdoc rewrite or re-parenting replaces the iframe document and fires `load` again.
  function bindFrame(frame) {
    let doc = null;
    try { doc = frame.contentDocument; } catch { doc = null; } // cross-origin frames stay unreachable
    const previous = frames.get(frame) || null;
    if (previous === doc) return;
    if (previous) for (const sub of subscriptions) unmount(sub, previous);
    frames.set(frame, doc);
    if (doc) for (const sub of subscriptions) mount(sub, doc, frame);
  }

  function onFrameLoad(event) { bindFrame(event.currentTarget); }

  function trackFrame(frame) {
    if (frames.has(frame) || !isChatFrame(frame)) return;
    frames.set(frame, null);
    frame.addEventListener('load', onFrameLoad);
    bindFrame(frame);
  }

  function untrackFrame(frame) {
    const doc = frames.get(frame);
    if (doc) for (const sub of subscriptions) unmount(sub, doc);
    frame.removeEventListener('load', onFrameLoad);
    frames.delete(frame);
  }

  function scan(node) {
    if (node?.nodeType !== 1) return;
    if (node.tagName === 'IFRAME') trackFrame(node);
    else node.querySelectorAll('iframe').forEach(trackFrame);
  }

  function stopObserving() {
    observer?.disconnect();
    observer = null;
    chat = null;
    for (const frame of [...frames.keys()]) untrackFrame(frame);
  }

  function ensureObserving() {
    const current = document.getElementById?.('chat') || null;
    if (current === chat && (observer || !current)) return;
    stopObserving();
    chat = current;
    if (!chat || typeof MutationObserver !== 'function') return;
    observer = new MutationObserver(records => {
      let removed = false;
      for (const record of records) {
        record.addedNodes.forEach(scan);
        if (record.removedNodes.length) removed = true;
      }
      if (removed) for (const frame of [...frames.keys()]) if (!frame.isConnected) untrackFrame(frame);
    });
    observer.observe(chat, { childList: true, subtree: true });
    scan(chat);
  }

  function subscribe(bind, { host }) {
    ensureObserving();
    const sub = { bind, cleanups: new Map() };
    subscriptions.add(sub);
    if (host) mount(sub, document, null);
    for (const [frame, doc] of frames) if (doc) mount(sub, doc, frame);
    return () => {
      if (!subscriptions.delete(sub)) return;
      for (const doc of [...sub.cleanups.keys()]) unmount(sub, doc);
      if (!subscriptions.size) stopObserving();
    };
  }

  /**
   * Listen to `type` on the host document and every chat iframe document.
   * @param {string} type
   * @param {(input: SurfaceInput) => void} handler
   * @param {boolean|AddEventListenerOptions} [options]
   * @returns {() => void} remove
   */
  function listenChatSurface(type, handler, options) {
    return subscribe((doc, frame) => {
      const listener = event => handler(surfaceInput(event, frame));
      doc.addEventListener(type, listener, options);
      return () => doc.removeEventListener(type, listener, options);
    }, { host: true });
  }

  /**
   * Apply CSS inside every chat iframe document (host CSS cannot reach them), including frames
   * created or re-rendered while it is active.
   * @param {string} cssText
   * @returns {() => void} remove
   */
  function styleChatFrames(cssText) {
    return subscribe(doc => {
      const style = doc.createElement('style');
      style.textContent = cssText;
      (doc.head || doc.documentElement).append(style);
      return () => style.remove();
    }, { host: false });
  }

  return { listenChatSurface, styleChatFrames, isChatFrame, getChatFrames };
}
