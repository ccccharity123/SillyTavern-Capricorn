import test from 'node:test';
import assert from 'node:assert/strict';
import {createRetrievalWorker} from '../retrieval-worker.js';
import {documentBlocks,obsoletePages,pageReference,pageKey,streamScores,topCandidates,RETRIEVAL_BLOCK_CHARS,RETRIEVAL_BLOCK_DOCS,projectionSize,pageAnchor} from '../retrieval-blocks.js';

function fixture(){
 const active=new Map(),pending=new Map(),pages=new Map();
 let writes=0;
 const key=(scope,owner,slot)=>JSON.stringify([scope,owner,slot]);
 const erase=(scope,generation)=>{for(const k of pages.keys()){const [s,g]=JSON.parse(k);if(s===scope&&g===generation)pages.delete(k);}};
 const store={
  active:async scope=>structuredClone(active.get(scope)??null),
  stage:async(scope,generation)=>{if(pending.has(scope))erase(scope,pending.get(scope));pending.set(scope,generation);return store.active(scope);},
  read:async(scope,owner,slot)=>structuredClone(pages.get(key(scope,owner,slot))??null),
  write:async(scope,generation,slot,bags)=>{if(pending.get(scope)!==generation)return false;writes++;pages.set(key(scope,generation,slot),structuredClone(bags));return true;},
  publish:async(scope,generation,snapshot)=>{if(pending.get(scope)!==generation)return false;for(const ref of obsoletePages(active.get(scope)?.pages||[],snapshot.pages))pages.delete(key(scope,ref.owner,ref.slot));active.set(scope,structuredClone(snapshot));pending.delete(scope);return true;},
  abandon:async(scope,generation)=>{if(pending.get(scope)!==generation)return false;erase(scope,generation);pending.delete(scope);return true;},
 };
 const worker=createRetrievalWorker(store);
 async function build(blocks,generation,scope='A'){
  const header={scope,revision:generation,generation};assert.equal(await worker({...header,type:'begin'}),true);
  let reused=0,total=0;const before=writes;
  for await(const block of blocks){const result=await worker({...header,type:'page',block});assert.ok(result);reused+=Number(result.reused);total++;}
  assert.ok(await worker({...header,type:'commit'}));return {reused,total,writes:writes-before};
 }
 return {active,pages,pending,store,worker,build,key,get writes(){return writes;}};
}
const blocks=docs=>documentBlocks(docs,()=>{},{stable:true});
const makeDocs=n=>Array.from({length:n},(_,i)=>({id:'s:'+i,search:i%7===0?'海边 约定 钥匙':'日常 相遇 '+i}));
async function exact(f,docs,revision,scope='A'){
 const expected=topCandidates(100);await streamScores(()=>docs,'海边 钥匙 日常',()=>{},expected.add,async()=>{});
 const actual=await f.worker({scope,revision,type:'top',query:'海边 钥匙 日常',limit:100});
 assert.deepEqual(actual,{matches:expected.matches,documents:docs.length,revision});
 assert.equal((await f.worker({scope,revision,type:'inspect'})).status,'ok');
}
test('5000 docs: local edits, front deletion and append preserve displaced pages and exact ranking',async t=>{
 const f=fixture(),original=makeDocs(5000);
 const first=await f.build(blocks(original),'g1');assert.equal(first.writes,first.total);
 const initial=f.active.get('A');
 // Drop one entire early block and change one document later.
 const remove=(await Array.fromAsync(blocks(original)))[0].length;
 const changed=original.slice(remove).map((d,i)=>i===2000?{...d,search:'新的 海边 约定'}:d);
 changed.push({id:'new',search:'海边 钥匙'});
 const second=await f.build(blocks(changed),'g2');
 t.diagnostic(JSON.stringify({initial:first,incremental:second}));
 assert.ok(second.reused/second.total>.9,JSON.stringify(second));
 assert.ok(second.writes<10,JSON.stringify(second));
 const snapshot=f.active.get('A');
 assert.ok(snapshot.pages.some((ref,i)=>ref.owner==='g1'&&ref.slot!==i));
 assert.equal(f.pages.size,snapshot.pages.length);
 assert.ok(!f.pages.has(f.key('A',initial.pages[0].owner,initial.pages[0].slot)));
 await exact(f,changed,'g2');
 // A second edit after relocation still uses the physical slot.
 const third=changed.filter((_,i)=>i!==10).map((d,i)=>i===100?{...d,search:'完全不同'}:d);
 assert.ok((await f.build(blocks(third),'g3')).reused/second.total>.85);
 await exact(f,third,'g3');
});
test('legacy ordinal manifests upgrade safely and preserve known pages',async()=>{
 const f=fixture(),docs=makeDocs(200),old=await Array.fromAsync(documentBlocks(docs,()=>{}));
 await f.build(old,'legacy');const active=f.active.get('A');active.pages=active.pages.map(ref=>ref.owner);
 await exact(f,docs,'legacy');
 const result=await f.build(old,'current');assert.equal(result.writes,0);assert.equal(result.reused,old.length);
 await exact(f,docs,'current');
});
test('abandoned or superseded stages keep committed moved references and isolate scopes',async()=>{
 const f=fixture(),docs=makeDocs(1000);await f.build(blocks(docs),'first');
 const remaining=docs.slice((await Array.fromAsync(blocks(docs)))[0].length);
 await f.build(blocks(remaining),'moved');await f.build(blocks(docs),'other','B');
 const h={scope:'A',generation:'aborted',revision:'aborted'};
 await f.worker({...h,type:'begin'});await f.worker({...h,type:'page',block:[{id:'new',search:'海边'}]});
 assert.equal(await f.worker({...h,type:'abandon'}),true);await exact(f,remaining,'moved');await exact(f,docs,'other','B');
 await f.worker({...h,type:'begin'});await f.worker({...h,type:'page',block:[{id:'new',search:'海边'}]});
 await f.build(blocks(remaining),'next');assert.ok([...f.pages.keys()].every(k=>JSON.parse(k)[1]!=='aborted'));await exact(f,remaining,'next');
});
test('duplicate and malformed physical references are rejected; corrupt anchor is rebuilt',async()=>{
 const f=fixture(),docs=makeDocs(300);await f.build(blocks(docs),'first');
 const snapshot=f.active.get('A');const original=structuredClone(snapshot);
 snapshot.pages[1]=snapshot.pages[0];assert.equal((await f.worker({type:'inspect',scope:'A',revision:'first'})).status,'corrupt');
 f.active.set('A',structuredClone(original));f.active.get('A').pages[0].anchor^=1;
 assert.equal((await f.worker({type:'inspect',scope:'A',revision:'first'})).status,'corrupt');
 const rebuilt=await f.build(blocks(docs),'fixed');assert.ok(rebuilt.writes>=1);await exact(f,docs,'fixed');
});
test('stable block limits and physical garbage collection do not depend on logical order',async()=>{
 const docs=makeDocs(1200);docs[5].search='x'.repeat(RETRIEVAL_BLOCK_CHARS-20);
 const result=await Array.fromAsync(blocks(docs));assert.deepEqual(result.flat(),docs);
 assert.ok(result.every(b=>b.length<=RETRIEVAL_BLOCK_DOCS&&b.reduce((n,d)=>n+projectionSize(d),0)<=RETRIEVAL_BLOCK_CHARS));
 const old=['g','g',{owner:'h',slot:3,anchor:pageAnchor('x')}],next=[{owner:'g',slot:1,anchor:1},{owner:'h',slot:3,anchor:2}];
 assert.deepEqual(obsoletePages(old,next).map(pageKey),[pageKey(pageReference('g',0))]);
});
test('explicit low-memory hint reduces only estimated cache capacity, not scores',async()=>{
 const {retrievalBudget}=await import('../retrieval-blocks.js');
 assert.equal(retrievalBudget(2).profile,'low');
 assert.equal(retrievalBudget(0.5).bagBytes,512*1024);
 for(const value of [null,0,NaN,Infinity,'2',4,8])assert.equal(retrievalBudget(value).profile,'standard');
 const docs=makeDocs(5000);
 const results=[];
 for(const memory of [2,8]){
  const top=topCandidates(100);
  await streamScores(()=>docs,'海边 日常',()=>{},top.add,async()=>{},{maxBytes:retrievalBudget(memory).compactBytes});
  results.push(top.matches);
 }
 assert.deepEqual(results[0],results[1]);
});
