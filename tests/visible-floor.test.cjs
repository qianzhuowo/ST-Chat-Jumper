const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');
before(() => ready);

function scene(boxes, options = {}) {
  const calls = [];
  let reads = 0;
  const rows = boxes.map(([id,top,bottom]) => ({
    matches: () => id != null, getAttribute: () => String(id),
    getBoundingClientRect: () => { reads++; return {top,bottom}; },
  }));
  const chat = { children:rows, querySelectorAll:()=>{ throw Error('unexpected full query'); } };
  rows.forEach(row => row.parentElement = chat);
  const scroll = {
    scrollTop:2000, scrollHeight:9000, clientTop:0, clientHeight:800,
    getBoundingClientRect:()=>({top:92,bottom:892,height:800}),
    scrollTo:o=>calls.push(o),...options.scroll,
  };
  const services = createHarness({
    window:{innerHeight:1000,visualViewport:options.visual},
    getChatContainer:()=>chat, getChatScrollElement:()=>scroll,
    getHostContext:()=>({chat:new Array(10000)}),
  });
  return { services, calls, reads:()=>reads, rows };
}

test('13px of #416 above a gap: #417 drives the badge and both alignments',()=>{
  const {services,calls,rows}=scene([[416,-500,105],[417,165,1500]]);
  assert.equal(services.getReadingMessage(),rows[1]);
  assert.equal(services.getCurrentFloor().id,417);
  for (const edge of ['start','end']) assert.equal(services.alignCurrentMessage(edge),true);
  assert.deepEqual(calls,[{top:2073,behavior:'instant'},{top:2608,behavior:'instant'}]);
});
test('visible pixels win even if a short message is entirely visible at the center',()=>{
  const {services}=scene([[12,-700,460],[13,470,510],[14,535,987]]);
  assert.equal(services.getCurrentFloor().id,12);
});
test('ties favor the center, even with unmounted history, hidden nodes and virtual spacers',()=>{
  const {services}=scene([[null,-700,108],[314,150,350],[315,0,0],[316,392,592],[317,610,810],[null,830,4600]]);
  assert.equal(services.getCurrentFloor().id,316);
});
test('the visual viewport clips both the selection and the alignment edges',()=>{
  const {services,calls}=scene([[22,-100,290],[23,290,480],[24,485,905]],{visual:{offsetTop:203,height:309}});
  assert.equal(services.getCurrentFloor().id,23);
  services.alignCurrentMessage('start'); services.alignCurrentMessage('end');
  assert.deepEqual(calls.map(o=>o.top),[2087,1968]);
});
test('no target means no jump, including when only a spacer is showing',()=>{
  const {services,calls}=scene([[0,-10,0],[null,0,990],[25,995,1500]]);
  assert.equal(services.getCurrentFloor().id,null);
  assert.equal(services.alignCurrentMessage('end'),false);
  assert.equal(calls.length,0);
});
test('geometry reads stay local in a 10000 message layout',()=>{
  const {services,reads}=scene(Array.from({length:10000},(_,i)=>[i,100*(i-7200),100*(i-7199)]));
  assert.equal(services.getCurrentFloor().id,7204);
  assert.ok(reads()<30);
});
test('center wins at exactly 5% of the viewport, but not beyond it', () => {
  for (const [height, expected] of [[280, 2], [279, 1]]) {
    const { services } = scene([[1,92,412], [2,420,420+height], [3,710,920]]);
    assert.equal(services.getCurrentFloor().id, expected);
  }
});
test('an explicit row is measured once and never replaced with another target', () => {
  const { services, rows, calls, reads } = scene([[1,-500,105],[2,165,1500]]);
  assert.equal(services.alignCurrentMessage('end', rows[0]), true);
  assert.equal(reads(), 1);
  assert.deepEqual(calls, [{ top: 1213, behavior: 'instant' }]);
  rows[0].parentElement = null;
  assert.equal(services.alignCurrentMessage('start', rows[0]), false);
  assert.equal(calls.length, 1);
});
