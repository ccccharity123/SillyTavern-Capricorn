import test from 'node:test';
import assert from 'node:assert/strict';
import {trashBatch,availableBatches,recoverBatch} from '../archive-batches.js';
const scope='card-a/chat',original={records:{a:{sourceMessage:1,content:'first'},b:{sourceMessage:3,content:'second'}}};
const trash=trashBatch(original,scope,['a','b','b']);
const [entry]=availableBatches(trash,scope);
test('one batch with no duplicate keys, scoped to the current branch',()=>{
  assert.deepEqual(entry.keys,['a','b']);
  assert.deepEqual(availableBatches(trash,'other'),[]);
  assert.throws(()=>recoverBatch(trash,'other',entry,()=>true));
  assert.equal(original.deletedKeys,undefined);
});
test('skip rewritten or missing sources and allow retry',()=>{
  const {next,restored}=recoverBatch(trash,scope,entry,floor=>floor===1);
  assert.deepEqual(restored,['a']);
  assert.deepEqual(availableBatches(next,scope)[0].keys,['b']);
  const again=recoverBatch(next,scope,entry,()=>true);
  assert.deepEqual(again.restored,['b']);
  assert.deepEqual(availableBatches(again.next,scope),[]);
});
test('never overwrite conflicting edits or reuse a stale deletion',()=>{
  const updated={...trash,records:{...original.records,a:{content:'changed'}}};
  const result=recoverBatch(updated,scope,entry,()=>true);
  assert.deepEqual(result.restored,['b']);
  const reDeleted=trashBatch(result.next,scope,['b'],'later');
  assert.deepEqual(recoverBatch(reDeleted,scope,entry,()=>true).restored,[]);
});
test('batch limit does not purge trash; ten thousand summaries',()=>{
  const keys=Array.from({length:10000},(_,i)=>String(i));
  let data={records:Object.fromEntries(keys.map(k=>[k,{sourceMessage:+k,content:k}]))};
  for(let i=0;i<11;i++) data=trashBatch(data,scope,[keys[i]]);
  data=trashBatch(data,scope,keys);
  assert.equal(availableBatches(data,scope).length,10);
  const {next,restored}=recoverBatch(data,scope,availableBatches(data,scope)[0],()=>true);
  assert.equal(restored.length,9989);
  assert.equal(Object.keys(next.archiveUI.trash).length,11);
});
