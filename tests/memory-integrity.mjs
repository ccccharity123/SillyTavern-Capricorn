import test from 'node:test';
import assert from 'node:assert/strict';
import {sameSources,createScanRetry,auditMemory} from '../memory-integrity.js';
import {memoryBackupSnapshot,mergeMemoryBackup} from '../backup.js';
test('source changes and mixed representations fail closed',()=>{
  const a=[{message_id:3,message:'old'}], b=[{message_id:3,message:'new'}];
  const source={source:{scope:'a',revision:1,epoch:2,last:3}};
  assert.equal(sameSources(a,b),false);
  assert.equal(sameSources(a,source),false);
  assert.equal(sameSources(source,a),false);
  assert.equal(sameSources(source,source),true);
  assert.equal(sameSources(source,{source:{...source.source,epoch:3}}),false);
  assert.equal(sameSources(a,[{...a[0]}]),true);
});
test('retry backs off, resets on successful recovery or chat switch',()=>{
 let now=0;
 const retry=createScanRetry(()=>now);
 assert.equal(retry.ready('a'),true);
 retry.fail('a');assert.equal(retry.ready('a'),false);
 now=1000;assert.equal(retry.ready('a'),true);
 retry.fail('a');assert.equal(retry.status('a').wait,2000);
 for(let i=0;i<20;i++)retry.fail('a');
 assert.equal(retry.status('a').wait,30000);
 assert.equal(retry.ready('b'),true);
 retry.fail('b');retry.success('b');assert.equal(retry.ready('b'),true);
});
test('audit reports duplicate active records without mutating or counting stale versions',()=>{
 const data={records:{a:{sourceMessage:1,content:'same text'},b:{sourceMessage:2,content:'same  text'},c:{sourceMessage:3,content:'same text'},d:{sourceMessage:4,content:'same text'},e:null},deletedKeys:{d:true}};
 const before=JSON.stringify(data);
 assert.deepEqual(auditMemory(data,f=>({1:'a',2:'b',3:'new',4:'d'})[f]),{active:2,deleted:1,inactive:1,duplicates:[[1,2]],invalid:1});
 assert.equal(JSON.stringify(data),before);
});
test('ten thousand entries, one source comparison per active entry',()=>{
 const records=Object.fromEntries(Array.from({length:10000},(_,i)=>[String(i),{sourceMessage:i,content:String(i)}]));
 let reads=0;
 const result=auditMemory({records},floor=>{reads++;return String(floor)});
 assert.equal(result.active,10000);assert.equal(reads,10000);assert.deepEqual(result.duplicates,[]);
});
test('backup round trip preserves deletion batch metadata',()=>{
 const scope='card/chat',key='1:12345678',row={sourceMessage:1,sourceHash:'12345678',title:'test',content:'test',deletedAt:'2026-12-22'};
 const batch={scope,time:row.deletedAt,keys:[key]};
 const raw={records:{[key]:row},deletedKeys:{[key]:true},archiveUI:{trash:{[key]:row},batches:[batch]}};
 const saved=memoryBackupSnapshot(scope,raw);
 assert.deepEqual(saved.data.archiveUI.batches,[batch]);
 const merged=mergeMemoryBackup({},saved.data);
 assert.deepEqual(merged.archiveUI.batches,[batch]);
 assert.equal(merged.deletedKeys[key],true);
});
import {planSummaryImport} from '../memory-integrity.js';
test('batch import preserves existing records, rejects stale sources and clears restored trash',()=>{
 const keys=['0:AAAAAAAA','1:BBBBBBBB','2:CCCCCCCC','3:DDDDDDDD'];
 const data={records:{[keys[0]]:{content:'keep'},[keys[1]]:{content:'deleted'}},deletedKeys:{[keys[1]]:true},archiveUI:{trash:{[keys[1]]:{content:'deleted'}},meta:{star:true}}};
 const items=keys.map((key,id)=>({candidate:{key,id},title:'title',content:'new'}));
 const result=planSummaryImport(data,items,id=>id===2?'stale':keys[id],()=>null);
 assert.equal(result.records[keys[0]].content,'keep');
 assert.equal(result.records[keys[1]].content,'new');
 assert.equal(result.records[keys[2]],undefined);
 assert.deepEqual([...result.restored],[keys[1],keys[3]]);
 assert.equal(result.skipped,2);
 assert.equal(result.deletedKeys[keys[1]],undefined);
 assert.equal(result.archiveUI.trash[keys[1]],undefined);
 assert.equal(data.deletedKeys[keys[1]],true);
 assert.equal(result.archiveUI.meta.star,true);
});

import {recoverReview} from '../memory-integrity.js';
test('failed review retains edited draft without auto-confirming',async()=>{
 const candidate={chat:'A',id:1,content:'original'};
 const deferred=new Map(),reported=[];
 const result=await recoverReview(candidate,{
  run:async c=>{c.draftTitle='edited';c.draftContent='edited text';throw Error('write failed');},
  current:c=>c.chat==='A',defer:c=>deferred.set(c.id,c),report:e=>reported.push(e.message),
 });
 assert.equal(result,false);
 assert.equal(deferred.get(1).draftContent,'edited text');
 assert.equal(deferred.get(1).content,'original');
 assert.deepEqual(reported,['write failed']);
});
test('review recovery never puts old chat candidate in new chat',async()=>{
 let scope='A',deferred=0;
 await recoverReview({chat:'A',id:1},{
  run:async()=>{scope='B';throw Error('switch');},current:c=>c.chat===scope,
  defer:()=>deferred++,report:()=>{},
 });
 assert.equal(deferred,0);
});
test('health audit does not count inconsistent stored source hash as active',()=>{
 const data={records:{'1:ABCD1234':{sourceMessage:1,sourceHash:'BAD00000',content:'text'},'2:ABCD1234':{sourceMessage:3,content:'bad floor'},'4:ABCD1234':{sourceMessage:4,sourceHash:'ABCD1234',content:'valid'}}};
 const result=auditMemory(data,f=>f+':ABCD1234');
 assert.equal(result.invalid,2);assert.equal(result.active,1);
});
