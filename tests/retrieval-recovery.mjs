import test from 'node:test';
import assert from 'node:assert/strict';
import {createRetrievalWorker} from '../retrieval-worker.js';
const scope='A',revision='r1';
function fixture(){
 let active=null;const pages=new Map();
 const key=(owner,ordinal)=>owner+':'+ordinal;
 const store={
  active:async()=>active,stage:async()=>active,
  read:async(_scope,owner,ordinal)=>pages.get(key(owner,ordinal)),
  write:async(_scope,owner,ordinal,bags)=>{pages.set(key(owner,ordinal),structuredClone(bags));return true;},
  publish:async(_scope,_generation,snapshot)=>{active=structuredClone(snapshot);return true;},
  abandon:async()=>true
 };
 const receive=createRetrievalWorker(store);
 const block=[{id:'one',search:'池骋 冬天 海边'},{id:'two',search:'夏天 山上'}];
 async function build(generation){
  const h={scope,revision,generation};
  await receive({...h,type:'begin'});
  const page=await receive({...h,type:'page',block});
  await receive({...h,type:'commit'});
  return page;
 }
 return {pages,active:()=>active,build,inspect:(r=revision)=>receive({scope,revision:r,type:'inspect'}),top:()=>receive({scope,revision,type:'top',query:'池骋 海边',limit:10})};
}
test('corrupt bag frequencies reject cached query and rebuild from original docs',async()=>{
 const f=fixture();await f.build('g1');const baseline=await f.top();
 assert.equal(baseline.matches[0].id,'one');
 const bag=f.pages.get('g1:0')[0];bag.f.set('bad',-2);
 assert.deepEqual(await f.top(),{invalid:true});
 assert.deepEqual(await f.build('g2'),{reused:false});
 assert.deepEqual(await f.top(),baseline);
});
test('missing page triggers invalid index and clean rebuild',async()=>{
 const f=fixture();await f.build('g1');f.pages.delete('g1:0');
 assert.deepEqual(await f.top(),{invalid:true});
 assert.deepEqual(await f.build('g2'),{reused:false});
 assert.equal((await f.top()).matches[0].id,'one');
});
test('malformed directory metadata rejected, valid pages reused to rebuild directory',async()=>{
 const f=fixture();await f.build('g1');const baseline=await f.top();
 const entry=f.active().directory.values().next().value;entry.pages=[999999];
 assert.deepEqual(await f.top(),{invalid:true});
 assert.deepEqual(await f.build('g2'),{reused:true});
 assert.deepEqual(await f.top(),baseline);
});
test('malformed active snapshot page owners never treated as a valid result',async()=>{
 const f=fixture();await f.build('g1');f.active().pages=[null];
 assert.deepEqual(await f.top(),{invalid:true});
 assert.deepEqual(await f.build('g2'),{reused:false});
 assert.equal((await f.top()).matches[0].id,'one');
});
test('client counts an invalid snapshot and allows a local fallback without worker crash',async()=>{
 const original=globalThis.Worker;
 globalThis.Worker=class {
  postMessage(message){queueMicrotask(()=>this.onmessage({data:{id:message.id,result:{invalid:true}}}));}
  terminate(){}
 };
 const {createRetrieval}=await import('../retrieval-client.js');
 const retrieval=createRetrieval();
 try {
  assert.equal(await retrieval.top('池骋',scope,revision,10),null);
  assert.equal(retrieval.metrics().invalidSnapshots,1);
  assert.equal(retrieval.metrics().failures,0);
  const fallback=await retrieval.topBlocks(()=>[{id:'one',search:'池骋 海边'}],'池骋',10);
  assert.equal(fallback.matches[0].id,'one');
 }finally{retrieval.stop();globalThis.Worker=original;}
});

test('explicit index audit verifies all bags and directory against reconstructed counts',async()=>{
 const f=fixture();await f.build('g1');
 assert.deepEqual(await f.inspect(),{status:'ok',documents:2,pages:1});
 assert.equal((await f.inspect('old-revision')).status,'stale');
 assert.equal((await f.inspect(null)).status,'unverified');
 const term=f.active().directory.keys().next().value;f.active().directory.delete(term);
 assert.deepEqual(await f.inspect(),{status:'corrupt',reason:'directory'});
});
test('explicit index audit flags missing page even when revision is stale',async()=>{
 const f=fixture();await f.build('g1');f.pages.delete('g1:0');
 assert.deepEqual(await f.inspect('other'),{status:'corrupt',reason:'page',page:1});
});
test('index health distinguishes absence, unavailable, and concurrent publication',async()=>{
 const empty=createRetrievalWorker({active:async()=>null});
 assert.deepEqual(await empty({type:'inspect',scope,revision}),{status:'absent'});
 const denied=createRetrievalWorker({active:async()=>false});
 assert.deepEqual(await denied({type:'inspect',scope,revision}),{status:'unavailable'});
 const f=fixture();await f.build('g1');let reads=0;
 const changing=createRetrievalWorker({active:async()=>++reads===1?f.active():{...f.active(),generation:'g2'},read:async()=>f.pages.get('g1:0')});
 assert.deepEqual(await changing({type:'inspect',scope,revision}),{status:'changed'});
});
