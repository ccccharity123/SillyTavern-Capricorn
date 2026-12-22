import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryCheckpointStore,createIndexedCheckpointAdapter,createCheckpointThrottle,checkpointAutoEnabled,setCheckpointAuto} from '../memory-checkpoints.js';
import {createBackup,parseBackup,mergeMemoryBackup} from '../backup.js';

const key='1:AABBCCDD';
const snapshot=(scope,content='a')=>({scope,data:{records:{[key]:{title:'test',content,sourceMessage:1,sourceHash:'AABBCCDD'}},settings:{vectorKey:'secret',weaveMode:'smart'}}});
function fixture(options={}){
  const map=new Map();let fail=false,seq=0;
  const adapter={read:async scope=>structuredClone(map.get(scope)),update:async(scope,fn)=>{
    const {next,result}=fn(structuredClone(map.get(scope)));
    if(next!==undefined){if(fail)throw Error('quota');map.set(scope,structuredClone(next));}
    return result;
  }};
  const store=createMemoryCheckpointStore(adapter,{clock:()=>123,id:()=>String(++seq),...options});
  return {map,store,fail:()=>{fail=true;}};
}
test('local backups isolate same-name chat scopes and omit secrets',async()=>{
  const {store,map}=fixture();
  const a=await store.save('roleA/chat',snapshot('roleA/chat'));
  await store.save('roleB/chat',snapshot('roleB/chat','other'));
  assert.equal((await store.list('roleA/chat')).length,1);
  assert.equal((await store.read('roleA/chat',a.id)).data.records[key].content,'a');
  assert.ok(!JSON.stringify(map.get('roleA/chat')).includes('secret'));
  await assert.rejects(store.read('roleB/chat',a.id),/不存在/);
  await assert.rejects(store.save('roleB/chat',snapshot('roleA/chat')),/不属于/);
});
test('deduplicate latest and rotate only committed oldest versions',async()=>{
  const {store}=fixture();
  const a=await store.save('A',snapshot('A','a'));
  assert.equal((await store.save('A',snapshot('A','a'))).id,a.id);
  assert.equal((await store.list('A')).length,1);
  const b=await store.save('A',snapshot('A','b'));
  const c=await store.save('A',snapshot('A','c'));
  const d=await store.save('A',snapshot('A','a'));
  assert.deepEqual((await store.list('A')).map(r=>r.id),[d.id,c.id,b.id]);
  await assert.rejects(store.read('A',a.id),/不存在/);
});
test('quota failure leaves existing history intact including would-be evictee',async()=>{
  const f=fixture();
  for(const content of ['a','b','c'])await f.store.save('A',snapshot('A',content));
  const before=await f.store.list('A');f.fail();
  await assert.rejects(f.store.save('A',snapshot('A','d')),/quota/);
  assert.deepEqual(await f.store.list('A'),before);
});
test('bounded UTF-8 byte capacity rejects oversized snapshots without deleting prior backups',async()=>{
  const {store}=fixture({maxSingle:1000,maxBytes:1200});
  const a=await store.save('A',snapshot('A','小'));
  await assert.rejects(store.save('A',snapshot('A','中'.repeat(400))),/容量/);
  assert.equal((await store.list('A'))[0].id,a.id);
  await store.save('A',snapshot('A','中'.repeat(100)));
  assert.ok((await store.list('A')).reduce((n,r)=>n+r.bytes,0)<=1200);
});
test('corruption is exposed and not silently overwritten or rotated; explicit deletion works',async()=>{
  const {store,map}=fixture();
  const a=await store.save('A',snapshot('A'));
  map.get('A').rows[0].text+=' ';
  assert.equal((await store.list('A'))[0].valid,false);
  await assert.rejects(store.read('A',a.id),/校验/);
  await assert.rejects(store.save('A',snapshot('A','b')),/校验/);
  assert.equal(await store.remove('A',a.id),true);
  assert.deepEqual(await store.list('A'),[]);
});
test('stored wrong-chat bucket fails closed without replacement',async()=>{
  const {store,map}=fixture();
  await store.save('A',snapshot('A'));
  map.set('B',map.get('A'));
  await assert.rejects(store.list('B'),/目录异常/);
  await assert.rejects(store.save('B',snapshot('B')),/目录异常/);
});
test('auto opt-in is scoped, defaults off, and storage rejection stays off',()=>{
  const map=new Map(),storage=()=>({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)});
  assert.equal(checkpointAutoEnabled(storage,'A'),false);
  setCheckpointAuto(storage,'A',true);
  assert.equal(checkpointAutoEnabled(storage,'A'),true);
  assert.equal(checkpointAutoEnabled(storage,'B'),false);
  setCheckpointAuto(storage,'A',false);
  assert.equal(checkpointAutoEnabled(storage,'A'),false);
  assert.equal(checkpointAutoEnabled(()=>{throw Error('denied');},'A'),false);
  assert.throws(()=>setCheckpointAuto(()=>{throw Error('denied');},'A',true),/denied/);
});
test('auto throttle coalesces attempts per chat without delaying other chats',()=>{
  let now=0;const claim=createCheckpointThrottle(600000,()=>now);
  assert.equal(claim('A'),true);assert.equal(claim('A'),false);assert.equal(claim('B'),true);
  now=599999;assert.equal(claim('A'),false);
  now=600000;assert.equal(claim('A'),true);
});
test('historical snapshot portable roundtrip and current-first merge respect tombstones',async()=>{
  const {store}=fixture();const saved=await store.save('A',snapshot('A','old'));
  const exported=createBackup({memory:await store.read('A',saved.id)});
  assert.equal(exported.music,null);assert.equal(exported.appearance,null);
  const restored=parseBackup(JSON.stringify(exported)).memory;
  const current=snapshot('A','new').data;
  assert.equal(mergeMemoryBackup(current,restored.data).records[key].content,'new');
  const deleted=mergeMemoryBackup({records:{},deletedKeys:{[key]:true}},restored.data);
  assert.equal(deleted.records[key],undefined);
});
test('adapter unavailable and closed states reject rather than pretending to save',async()=>{
  const adapter=createIndexedCheckpointAdapter(()=>undefined);
  await assert.rejects(adapter.read('A'),/不支持/);
  adapter.close();await assert.rejects(adapter.update('A',()=>({})),/已关闭/);
});
