import test from 'node:test';
import assert from 'node:assert/strict';
import {streamScores,createBagCache,readBags,RETRIEVAL_BLOCK_CHARS} from '../retrieval-blocks.js';
import {createRetrieval} from '../retrieval-client.js';
import {boundedRecall,RecallTimeout} from '../recall-deadline.js';

test('compact scoring traverses a 5000-document corpus once with identical dense scores and order',async()=>{
 const docs=Array.from({length:5000},(_,i)=>({id:'s:'+i,search:i%7===0?'海边 钥匙 海边':'日常 相遇 '+i}));
 async function run(maxBytes){
  const scores=[];let scans=0,metrics;
  const count=await streamScores(()=>{scans++;return docs;},'海边 钥匙',()=>{},(id,score)=>scores.push([id,score]),async()=>{}, {maxBytes,onMetrics:v=>metrics=v});
  return {scores,count,scans,metrics};
 }
 const compact=await run(4*1024*1024),rescan=await run(4096);
 assert.equal(compact.count,5000);assert.equal(compact.scans,1);assert.equal(rescan.scans,2);
 assert.deepEqual(compact.scores,rescan.scores);
 assert.equal(compact.metrics.passes,1);assert.equal(rescan.metrics.passes,2);
 assert.ok(rescan.metrics.peakBytes<=4096);
});
test('oversized partial bags never pollute subsequent queries or the complete cache',async()=>{
 const doc={id:'x',search:'钥匙 海边 '.repeat(RETRIEVAL_BLOCK_CHARS/2)};
 const cache=createBagCache();cache.activate('a');
 const [first]=await readBags([doc],[],['钥'],()=>{},cache);
 const [second]=await readBags([doc],[first],['海'],()=>{},cache);
 const [fresh]=await readBags([doc],[],['海']);
 assert.deepEqual(second,fresh);assert.equal(cache.metrics().documents,0);
});
test('bag cache is bounded LRU, exact-content keyed and scope isolated',async()=>{
 const cache=createBagCache({maxBytes:4096,maxDocs:2});cache.activate('a');
 const docs=['a','b','c'].map(id=>({id,search:'海边 '+id}));
 await readBags(docs.slice(0,2),[],[],()=>{},cache);
 assert.ok(cache.get(docs[0]));await readBags([docs[2]],[],[],()=>{},cache);
 assert.equal(cache.get(docs[1]),undefined);
 const changed={id:'a',search:'山上'};
 assert.equal(cache.get(changed),undefined);await readBags([changed],[],[],()=>{},cache);
 assert.ok(cache.get(changed));assert.ok(cache.metrics().bytes<=4096);
 cache.activate('b');assert.equal(cache.metrics().documents,0);assert.equal(cache.get(changed),undefined);
});
test('compact and rescan paths stop at cancellation without reporting completion',async()=>{
 for(const maxBytes of [4096,4*1024*1024]){
  let cancelled=false,reported=false;
  const docs=Array.from({length:300},(_,i)=>({id:''+i,search:'海边'}));
  await assert.rejects(streamScores(()=>docs,'海边',()=>{if(cancelled)throw Error('cancelled');},()=>{},async()=>{cancelled=true;},{maxBytes,onMetrics:()=>{reported=true;}}),/cancelled/);
  assert.equal(reported,false);
 }
});
test('background abort terminates a blocked worker immediately without fault backoff',async()=>{
 const previous=globalThis.Worker;let terminated=0,posted;
 globalThis.Worker=class{postMessage(m){posted=m;if(m.type==='top')queueMicrotask(()=>this.onmessage({data:{id:m.id,result:{revision:'r',documents:0,matches:[]}}}));}terminate(){terminated++;}};
 const client=createRetrieval(),controller=new AbortController();
 try{
  const warm=client.warmBlocks([{id:'a',search:'x'}],'a',()=>{},'r',{signal:controller.signal});
  assert.equal(posted.type,'begin');
  const rejection=assert.rejects(warm,/替代|取消/);controller.abort();await rejection;
  assert.equal(terminated,1);assert.equal(client.metrics().failures,0);
  assert.deepEqual(await client.top('x','a','r',5),{revision:'r',documents:0,matches:[]});
 }finally{client.stop();globalThis.Worker=previous;}
});
test('throwing timeout cancellation cannot strand recall',async()=>{
 await assert.rejects(boundedRecall(()=>new Promise(()=>{}),{ms:10,cancel:()=>{throw Error('cancel broken');}}),RecallTimeout);
});
test('worker complete bags remain query independent across release, edits and scope change',async()=>{
 const {createRetrievalWorker}=await import('../retrieval-worker.js');
 const {queryTerms}=await import('../retrieval-blocks.js');
 const worker=createRetrievalWorker({});
 for(const [scope,search,query] of [['a','海边 钥匙','海边'],['a','海边 钥匙','钥匙'],['a','山上','钥匙'],['b','海边','海边']]){
  const block=[{id:'same',search}],terms=queryTerms(query);
  const stats=await worker({type:'stats',scope,block,terms});
  const result=await worker({type:'scores',scope,block,terms,stats});
  const expected=[];await streamScores(()=>block,query,()=>{},(_,score)=>expected.push(score));
  assert.deepEqual(result,expected);
  await worker({type:'release'});
 }
});
