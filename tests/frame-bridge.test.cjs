const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let bridgeModule;
before(async () => { bridgeModule = await import('../src/frame-bridge.js'); });

class Doc {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  emit(type, values = {}) { const event = { type, target: this.body, ...values }; for (const fn of this.listeners.get(type) || []) fn(event); return event; }
  count() { return [...this.listeners.values()].reduce((n, s) => n + s.size, 0); }
}
function setup() {
  const observers = [];
  globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} disconnect() { this.disconnected = true; } };
  const mes = { closest: sel => (sel === '#chat .mes[mesid]' ? mes : null) };
  const frame = new Doc();
  Object.assign(frame, {
    tagName: 'IFRAME', nodeType: 1, isConnected: true, offsetWidth: 200, offsetHeight: 100, clientLeft: 0, clientTop: 0,
    contentDocument: new Doc(), closest: mes.closest, matches: sel => sel === '#chat .mes[mesid] iframe',
    getBoundingClientRect: () => ({ left: 50, top: 300, width: 400, height: 200 }),
  });
  frame.contentDocument.body = { closest: () => null };
  const chat = { nodeType: 1, tagName: 'DIV', querySelectorAll: () => [frame] };
  const host = new Doc(); host.body = { closest: () => null }; host.getElementById = id => (id === 'chat' ? chat : null);
  globalThis.document = host;
  return { host, frame, observers, services: bridgeModule.createFeature() };
}

test('chat iframe events reach surface listeners as host-coordinate input attributed to the iframe', () => {
  const { host, frame, services } = setup();
  const seen = [];
  const remove = services.listenChatSurface('pointerdown', input => seen.push(input), true);
  host.emit('pointerdown', { clientX: 5, clientY: 6 });
  const inner = frame.contentDocument.emit('pointerdown', { clientX: 10, clientY: 20 });
  assert.deepEqual({ x: seen[0].x, y: seen[0].y, frame: seen[0].frame }, { x: 5, y: 6, frame: null });
  // Scaled by the rendered/layout size ratio (2x) and offset by the iframe rect.
  assert.deepEqual({ x: seen[1].x, y: seen[1].y }, { x: 70, y: 340 });
  assert.equal(seen[1].target, frame); assert.equal(seen[1].innerTarget, frame.contentDocument.body); assert.equal(seen[1].event, inner);
  remove();
  assert.equal(host.count() + frame.contentDocument.count(), 0);
});

test('a replaced iframe document (srcdoc rewrite) is rebound and the old one released', () => {
  const { frame, services } = setup();
  let hits = 0;
  services.listenChatSurface('click', () => hits++);
  const old = frame.contentDocument;
  frame.contentDocument = new Doc(); frame.contentDocument.body = { closest: () => null };
  frame.emit('load', { currentTarget: frame });
  old.emit('click'); frame.contentDocument.emit('click');
  assert.equal(hits, 1); assert.equal(old.count(), 0);
});

test('frame styles reach only chat iframes, follow document replacement and are removed', () => {
  const { frame, services } = setup();
  const withHead = doc => { doc.head = { nodes: [], append(el) { this.nodes.push(el); el.remove = () => { this.nodes = this.nodes.filter(n => n !== el); }; } }; doc.createElement = () => ({}); return doc; };
  withHead(frame.contentDocument);
  const remove = services.styleChatFrames('*{cursor:crosshair}');
  assert.equal(frame.contentDocument.head.nodes[0].textContent, '*{cursor:crosshair}');
  const old = frame.contentDocument;
  frame.contentDocument = withHead(new Doc()); frame.contentDocument.body = { closest: () => null };
  frame.emit('load', { currentTarget: frame });
  assert.equal(frame.contentDocument.head.nodes.length, 1); assert.equal(old.head.nodes.length, 0);
  remove(); assert.equal(frame.contentDocument.head.nodes.length, 0);
});

test('removed iframes are untracked and the last listener stops observing', () => {
  const { frame, observers, services } = setup();
  const remove = services.listenChatSurface('keydown', () => {});
  frame.isConnected = false;
  observers[0].fn([{ addedNodes: [], removedNodes: [frame] }]);
  assert.equal(frame.contentDocument.count(), 0); assert.equal(frame.count(), 0);
  remove(); assert.equal(observers[0].disconnected, true);
});
