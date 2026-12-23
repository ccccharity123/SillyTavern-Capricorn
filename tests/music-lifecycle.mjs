import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaybackRecovery} from '../music-lifecycle.js';

function fixture(overrides={},play){
  let time=5000,calls=[],logs=[];
  const state={key:1,eligible:true,paused:false,hidden:false,interrupted:false,...overrides};
  const recovery=createPlaybackRecovery({read:()=>({...state}),now:()=>time,
    log:msg=>logs.push(msg),play:info=>{calls.push(info);return play?play(info,state):Promise.resolve().then(()=>{state.paused=false;})}});
  const emit=(event,update={})=>{Object.assign(state,update);recovery.notify(event);};
  return {state,recovery,emit,calls,logs,advance:n=>time+=n,flush:()=>new Promise(resolve=>setImmediate(resolve))};
}

test('status bar blur without visibilitychange recovers a late unexpected pause',async()=>{
 const f=fixture();f.emit('blur');f.advance(15000);f.emit('pause',{paused:true});
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].onReturn,false);
 await f.flush();assert.equal(f.state.paused,false);
 f.emit('focus');assert.equal(f.calls.length,1);
});
test('pause arriving before visibility or blur is correlated without stealing arbitrary visible pauses',async()=>{
 const f=fixture();
 f.emit('pause',{paused:true});assert.equal(f.calls.length,0);
 f.advance(300);f.emit('visibility',{hidden:true});
 assert.equal(f.calls.length,1);await f.flush();
 const g=fixture();g.emit('pause',{paused:true});g.advance(10000);g.emit('blur');g.emit('focus');
 assert.equal(g.calls.length,0);
});
test('hidden and return retries are bounded; repeated visibility/focus do not loop',async()=>{
 const f=fixture({},()=>Promise.reject(new DOMException('denied','NotAllowedError')));
 f.emit('visibility',{hidden:true});f.advance(5000);f.emit('pause',{paused:true});
 await f.flush();f.emit('blur');f.emit('visibility',{hidden:true});f.emit('pause');
 assert.equal(f.calls.length,1);
 f.emit('visibility',{hidden:false});await f.flush();
 f.emit('focus');f.emit('pageshow');f.emit('resume');await f.flush();
 assert.equal(f.calls.length,2);assert.deepEqual(f.calls.map(x=>x.onReturn),[false,true]);
});
test('foreground return spends its reserved retry when a hidden play settles late',async()=>{
 let reject;
 const f=fixture({},(info,state)=>{
  if(!info.onReturn)return new Promise((_,r)=>{reject=r;});
  state.paused=false;return Promise.resolve();
 });
 f.emit('blur');f.emit('pause',{paused:true});
 f.emit('focus');assert.equal(f.calls.length,1);
 reject(new DOMException('blocked','NotAllowedError'));await f.flush();
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].onReturn,true);assert.equal(f.state.paused,false);
});
test('system interruption never competes for audio and resumes only after session release',async()=>{
 const f=fixture();
 f.emit('session',{interrupted:true});f.emit('pause',{paused:true});
 f.emit('blur');f.emit('focus');assert.equal(f.calls.length,0);
 f.emit('session',{interrupted:false});await f.flush();
 assert.equal(f.calls.length,1);assert.equal(f.state.paused,false);
});
test('manual or system-media-control pause, no source, disabled, error and ended are ineligible',async()=>{
 for(const reason of ['manual','system','no-source','ended','error','disabled','loading']){
  const f=fixture();f.emit('visibility',{hidden:true});f.emit('pause',{paused:true,eligible:false});
  f.emit('focus',{hidden:false});f.emit('session');await f.flush();assert.equal(f.calls.length,0,reason);
 }
});
test('changing tracks or explicit cancellation prevents pending recovery and stale completions',async()=>{
 let reject;
 const f=fixture({},()=>new Promise((_,r)=>{reject=r;}));
 f.emit('blur');f.emit('pause',{paused:true});
 f.recovery.cancel();f.emit('focus',{key:2,eligible:true,paused:true});
 reject(Error('old track'));await f.flush();assert.equal(f.calls.length,1);
 assert.equal(f.recovery.status().pending,false);
});
test('healthy playback is never touched on any lifecycle event',async()=>{
 const f=fixture();
 for(const event of ['blur','visibility','focus','pagehide','freeze','resume','pageshow','session','playing'])f.emit(event);
 await f.flush();assert.equal(f.calls.length,0);
});
test('freeze and pagehide defer recovery until restore; a pause after return is correlated',async()=>{
 const f=fixture();
 f.emit('pagehide');f.emit('freeze',{hidden:true});f.emit('pause',{paused:true});
 assert.equal(f.calls.length,0);f.emit('resume',{hidden:false});f.emit('pageshow');await f.flush();
 assert.equal(f.calls.length,1);
 const g=fixture();g.emit('blur');g.emit('focus');g.advance(300);g.emit('pause',{paused:true});
 assert.equal(g.calls.length,1);assert.equal(g.calls[0].onReturn,true);
});
test('fresh background episode after successful resume has a fresh bounded budget',async()=>{
 const f=fixture();
 for(let i=0;i<3;i++){
   f.emit('blur');f.emit('pause',{paused:true});await f.flush();
   f.emit('playing');f.emit('focus');f.advance(3000);
 }
 assert.equal(f.calls.length,3);
});
test('destroy invalidates jobs and prevents new attempts',async()=>{
 const f=fixture();f.recovery.destroy();
 f.emit('blur');f.emit('pause',{paused:true});f.emit('focus');await f.flush();
 assert.equal(f.calls.length,0);
});
test('a reported focus transition can correlate pause even when window blur is not dispatched',async()=>{
 const f=fixture({focused:true});
 f.emit('playing');
 f.emit('pause',{paused:true,focused:false});
 assert.equal(f.calls.length,1);await f.flush();
 f.emit('focus',{focused:true});assert.equal(f.calls.length,1);
 const g=fixture({focused:false});g.emit('pause',{paused:true});
 assert.equal(g.calls.length,0,'initial false focus is not interruption evidence');
});
test('WebView return-only signal recovers a previously playing element even if pause event was missed',async()=>{
 const f=fixture();f.emit('playing');
 f.emit('focus',{paused:true});assert.equal(f.calls.length,1);assert.equal(f.calls[0].onReturn,true);
 await f.flush();
 const g=fixture();g.emit('pause',{paused:true});g.advance(300);g.emit('focus');
 assert.equal(g.calls.length,1);
});
test('audio session interruption with no pause event waits for actual release',async()=>{
 const f=fixture();f.emit('playing');
 f.emit('session',{interrupted:true,paused:true});
 assert.equal(f.calls.length,0);
 f.emit('session',{interrupted:false});assert.equal(f.calls.length,1);
 await f.flush();
});
test('stale playing event cannot erase an actual interruption pause',async()=>{
 const f=fixture({},()=>Promise.reject(new DOMException('blocked','NotAllowedError')));
 f.emit('blur');f.emit('pause',{paused:true});await f.flush();
 assert.equal(f.recovery.status().pending,true);
 f.emit('playing',{paused:true});
 assert.equal(f.recovery.status().pending,true);
 f.emit('focus');await f.flush();
 assert.equal(f.calls.length,2);
});
