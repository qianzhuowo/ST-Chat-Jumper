const test = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');
async function setup(message = { swipe_id: 0, swipes: ['one','two'] }) {
  await ready;
  const calls = [], notices = [];
  const ctx = { chat:[message], chatId:'a', extensionSettings:{},
    swipe:{ state:()=> 'none', to:(...a)=>{ calls.push(a); } },
    POPUP_TYPE:{CONFIRM:2},callGenericPopup:async()=>true };
  const win = new EventTarget();
  win.SillyTavern = {getContext:()=>ctx};
  const s=createHarness({window:win, toastInfo:m=>notices.push(m), refreshButtonLayout(){}});
  return {s,ctx,calls,notices,message,win};
}

test('invalid branch data and non-AI end pages never generate',async()=>{
  for (const m of [{}, {swipe_id:0}, {swipes:['a','b']},{is_user:true,swipe_id:0,swipes:['a']},
      {is_system:true,swipe_id:1,swipes:['a','b']},{swipe_id:-1,swipes:['a','b']},{swipe_id:'0',swipes:['a','b']}]) {
    const {s,calls}=await setup(m);
    assert.equal(await s.handleAction('quickPage'),false);
    assert.equal(await s.executeShortcutAction({type:'plugin',id:'quickPage'}),false);
    assert.deepEqual(calls,[]);
  }
});
test('bounded target, previous wrap, busy host and simultaneous clicks',async()=>{
  const {s,ctx,calls}=await setup();
  await Promise.all([s.handleAction('quickPage'),s.handleAction('quickPage')]);
  await s.handleAction('quickPageLeft');
  ctx.swipe.state=()=> 'swiping';
  await s.handleAction('quickPage');
  assert.deepEqual(calls,[[null,'right',{forceSwipeId:1}],[null,'left',{forceSwipeId:1}]]);
});
test('end page uses the live native button once per activation, even without the swipe API',async()=>{
  const {s,ctx,calls}=await setup({swipe_id:1,swipes:['a','b']});
  let clicks=0, prompts=0;
  ctx.callGenericPopup=async()=>{prompts++;return true};
  const arrow={isConnected:true,matches:()=>false,closest:()=>null,click(){clicks++}};
  const row={matches:q=>q==='.mes.last_mes[mesid="0"]',querySelector:()=>arrow};
  s.document.getElementById=id=>id==='chat'?{lastElementChild:row}:null;
  await Promise.all([s.handleAction('quickPage'),s.handleAction('quickPage')]);
  assert.equal(clicks,1);
  assert.equal(prompts,0);
  assert.deepEqual(calls,[]);
  delete ctx.swipe.to;
  assert.equal(await s.executeShortcutAction({type:'plugin',id:'quickPage'}),true);
  assert.equal(clicks,2);
  await s.handleAction('confirmReroll');
  assert.equal(prompts,1);
  assert.equal(clicks,3);
});
test('disabled arrow, chat switch and interrupted native click do not retry via API',async()=>{
  const {s,ctx,calls}=await setup({swipe_id:1,swipes:['a','b']});
  let count=0;
  const arrow={isConnected:true,matches:()=>true,closest:()=>null,click(){count++;throw Error('interrupted')}};
  s.document.getElementById=()=>({querySelector:()=>({querySelector:()=>arrow})});
  assert.equal(await s.handleAction('quickPage'),false);
  arrow.matches=()=>false;
  const pending=s.handleAction('quickPage');
  ctx.chatId='changed';
  assert.equal(await pending,false);
  assert.equal(count,0);
  assert.equal(await s.handleAction('quickPage'),false);
  assert.equal(count,1);
  assert.deepEqual(calls,[]);
});
test('without the arrow, 1/1, 2/2 and first plain reply fall back once without a popup',async()=>{
  for(const message of [{mes:'first'}, {swipe_id:0,swipes:['a']}, {swipe_id:1,swipes:['a','b']}]) {
    const {s,ctx,calls}=await setup(message);
    let prompts=0;
    ctx.callGenericPopup=async()=>{prompts++;return false};
    assert.equal(await s.handleAction('quickPage'),true);
    assert.equal(await s.executeShortcutAction({type:'plugin',id:'quickPage'}),true);
    assert.equal(prompts,0);
    assert.deepEqual(calls,[[null,'right',{}],[null,'right',{}]]);
  }
});
test('end-page double activation and busy generation cannot start duplicate swipes',async()=>{
  const {s,ctx,calls}=await setup({swipe_id:1,swipes:['a','b']});
  await Promise.all([s.handleAction('quickPage'),s.executeShortcutAction({type:'plugin',id:'quickPage'})]);
  ctx.isGenerating=true;
  await s.handleAction('quickPage');
  assert.equal(calls.length,1);
});
test('old automatic wheel label is updated without changing custom labels',async()=>{
  const {normalizeRadialConfig}=await import('../src/radial-config.js');
  const items=['下一分支（不生成）','我的右翻'].map(label=>({label,action:{type:'plugin',id:'quickPage'}}));
  const config=normalizeRadialConfig({menus:[{id:'main',items}]});
  assert.deepEqual(config.menus[0].items.map(i=>i.label),['右翻（末页重抽）','我的右翻']);
});
test('the separate optional action still requires confirmation',async()=>{
  for (const mode of ['cancel','switch','change','destroy','yes']) {
    const {s,ctx,calls,message}=await setup();
    await s.handleAction('confirmReroll');
    assert.equal(calls.length,0);
    message.swipe_id=1;
    ctx.callGenericPopup=async()=>{
      if(mode==='switch') ctx.chatId='b';
      if(mode==='change') message.swipes.push('third');
      if(mode==='destroy') s.state.lifecycle.instanceDestroyed=true;
      return mode!=='cancel';
    };
    await s.executeShortcutAction({type:'plugin',id:'confirmReroll'});
    assert.equal(calls.length,Number(mode==='yes'));
  }
});
test('late provider, no selection disclosure, registration validation and teardown',async()=>{
  const {s,win,ctx}=await setup();
  const stop=s.mountPanelButtons(), key=Symbol.for('st.chat-jumper.buttons.v1'), api=win[key];
  assert.equal(api.version,1);
  assert.equal(await s.openPanelButton('ext-tuiqiao'),false);
  const seen=[];
  const ref={type:'plugin',id:'ext-example'};
  const def={id:ref.id,label:'示例',open:(...args)=>seen.push(args)};
  const off=api.register(def);
  assert.throws(()=>api.register(def));
  assert.throws(()=>api.register({...def,id:'quickPage'}));
  assert.throws(()=>api.register({...def,id:'ext-other',icon:'<svg>'}));
  assert.equal(await s.executeShortcutAction(ref,{text:'private'}),true);
  assert.deepEqual(seen,[[]]);
  s.saveButtonSettings([{id:ref.id,enabled:true}],1);
  off();
  assert.equal(s.isButtonAvailable(ref.id),false);
  assert.equal(s.getButtonSettings(1)[0].enabled,true);
  api.register(def); off();
  assert.equal(s.isButtonAvailable(ref.id),true);
  assert.ok(ctx.extensionSettings['ST-Chat-Jumper'].toolbarButtons);
  stop();
  assert.equal(win[key],undefined);
  assert.throws(()=>api.register(def));
  assert.equal(s.isButtonAvailable(ref.id),false);
});
test('only the two message shortcuts can resolve a pressed row',async()=>{
  const {s,win,calls}=await setup();
  const stop=s.mountPanelButtons();
  const seen=[];
  win[Symbol.for('st.chat-jumper.buttons.v1')].register({
    id:'ext-isolated', label:'local', open:(...args)=>seen.push(args)
  });
  let reads=0;
  const stale=()=>{ reads++; return null; };
  const run=id=>s.executeShortcutAction({type:'plugin',id},{text:'private'},stale);
  await run('ext-isolated');
  await run('quickPage');
  assert.deepEqual(seen,[[]]);
  assert.deepEqual(calls,[[null,'right',{forceSwipeId:1}]]);
  assert.equal(reads,0);
  for(const id of ['ext-tuiqiao-lens','ext-baibai-tag']) assert.equal(await run(id),false);
  assert.equal(reads,2);
  stop();
});
test('malformed floor cannot enter slash command execution',async()=>{
  const {s,ctx}=await setup();
  let count=0;
  ctx.executeSlashCommandsWithOptions=async()=>count++;
  assert.equal(await s.executeChatJump('1 | /send x'),false);
  assert.equal(count,0);
});
