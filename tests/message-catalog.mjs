import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createMessageCatalog} from '../message-catalog.js';

function fixture(count=8){
  let now=0,scope='A',readHook;
  const chat=Array.from({length:count},(_,i)=>({mes:'floor '+i,is_user:i%2===0,is_system:false}));
  const eventSource=new EventEmitter();
  const eventTypes=Object.fromEntries(['CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','MESSAGE_SWIPE_DELETED'].map(k=>[k,k]));
  const host={chat,eventSource,eventTypes};
  const calls=[];
  const catalog=createMessageCatalog({
    context:()=>host,scope:()=>scope,last:()=>host.chat.length-1,clock:()=>now,
    read(start,end,full){
      calls.push([start,end,full]);
      const rows=host.chat.slice(start,end+1).flatMap((m,i)=>m.is_user||m.is_system?[]:[{message_id:start+i,message:m.mes,is_hidden:!!m.is_hidden,name:m.name}]);
      return readHook?readHook(rows,start,end,full):rows;
    },
  });
  return {catalog,host,calls,now:v=>now=v,hook:fn=>readHook=fn,scope:v=>scope=v,edit(i,value,event=true){host.chat[i].mes=value;if(event)eventSource.emit('MESSAGE_EDITED',i);}};
}
test('partial full read is rejected without publishing a partial snapshot',()=>{
  const f=fixture(),before=f.catalog.snapshot();
  f.catalog.invalidate();f.hook(rows=>rows.slice(1));
  assert.throws(()=>f.catalog.snapshot(),/不完整/);
  assert.equal(before.get(1).message,'floor 1');
  assert.equal(f.catalog.metrics().revision,before.revision);
  f.hook(null);
  const after=f.catalog.snapshot();
  assert.equal(after.messages().length,4);
  assert.equal(f.catalog.metrics().rejectedReads,1);
});
test('duplicate floor and non-string message are rejected',()=>{
  const f=fixture();
  f.hook(rows=>[...rows,rows[0]]);
  assert.throws(()=>f.catalog.snapshot(),/读取失败/);
  f.hook(rows=>[{...rows[0],message:null},...rows.slice(1)]);
  assert.throws(()=>f.catalog.snapshot(),/读取失败/);
  assert.equal(f.catalog.metrics().revision,0);
});
test('partial incremental read falls back to a verified full read',()=>{
  const f=fixture(),old=f.catalog.snapshot();
  f.edit(1,'edited');
  f.hook((rows,_start,_end,full)=>full?rows:[]);
  const next=f.catalog.snapshot();
  assert.equal(next.get(1).message,'edited');
  assert.equal(old.get(1).message,'floor 1');
  assert.equal(f.catalog.metrics().fullReads,2);
  assert.equal(f.catalog.metrics().rejectedReads,1);
});
test('user and system holes are not mistaken for missing assistant rows',()=>{
  const f=fixture();
  f.host.chat[3].is_system=true;
  const s=f.catalog.snapshot();
  assert.deepEqual(s.messages().map(r=>r.message_id),[1,5,7]);
});
test('contiguous edit events are coalesced and preserve previous snapshot',()=>{
  const f=fixture(1000),old=f.catalog.snapshot();
  for(let i=20;i<30;i++)f.edit(i,'changed '+i);
  const next=f.catalog.snapshot();
  assert.deepEqual(f.calls.slice(1),[[20,29,false]]);
  assert.deepEqual([...next.changesSince(old.revision)],[21,23,25,27,29]);
  assert.equal(next.get(21).message,'changed 21');
  assert.equal(old.get(21).message,'floor 21');
  assert.strictEqual(next.get(31),old.get(31));
});
test('50,000-floor stable reconciliation does not invalidate revision or retained rows',()=>{
  const f=fixture(50000),old=f.catalog.snapshot();
  f.now(120001);
  const next=f.catalog.snapshot({reconcile:true});
  assert.strictEqual(next,old);
  assert.strictEqual(next.get(49999),old.get(49999));
  assert.equal(f.catalog.metrics().fullReads,2);
  assert.equal(f.catalog.metrics().unchangedReconciliations,1);
});
test('missed historical edit found by reconciliation creates a small journal',()=>{
  const f=fixture(1000),old=f.catalog.snapshot();
  f.edit(5,'missed',false);f.now(120001);
  const next=f.catalog.snapshot({reconcile:true});
  assert.deepEqual([...next.changesSince(old.revision)],[5]);
  assert.equal(next.get(5).message,'missed');
  assert.strictEqual(next.get(7),old.get(7));
});
test('tail deletion does not retract surviving assistant rows',()=>{
  const f=fixture(),old=f.catalog.snapshot();
  f.host.chat.pop();f.host.eventSource.emit('MESSAGE_DELETED');
  const next=f.catalog.snapshot();
  assert.equal(next.get(7),undefined);
  assert.deepEqual([...next.changesSince(old.revision)],[7]);
  assert.equal(next.get(5).message,'floor 5');
});
test('scope switch refuses the still-loaded prior native chat and recovers on new array',()=>{
  const f=fixture(),old=f.catalog.snapshot();
  f.scope('B');
  assert.throws(()=>f.catalog.snapshot(),/尚未就绪/);
  f.host.chat=[{mes:'B',is_user:false}];
  const next=f.catalog.snapshot();
  assert.equal(next.scope,'B');
  assert.equal(next.get(0).message,'B');
  assert.equal(next.changesSince(old.revision),null);
});
test('event during read rejects snapshot and does not publish a new revision',()=>{
  const f=fixture(),old=f.catalog.snapshot();
  f.catalog.invalidate();
  f.hook(rows=>{f.host.eventSource.emit('MESSAGE_EDITED',1);return rows;});
  assert.throws(()=>f.catalog.snapshot(),/读取期间剧情已更新/);
  assert.equal(f.catalog.metrics().revision,old.revision);
  f.hook(null);assert.equal(f.catalog.snapshot().get(1).message,'floor 1');
});
test('same-length native array replacement during read is not published',()=>{
  const f=fixture(),old=f.catalog.snapshot();
  f.catalog.invalidate();
  f.hook(rows=>{f.host.chat=f.host.chat.map(m=>({...m,mes:'replacement'}));return rows;});
  assert.throws(()=>f.catalog.snapshot(),/读取期间剧情已更新/);
  assert.equal(f.catalog.metrics().revision,old.revision);
  f.hook(null);assert.equal(f.catalog.snapshot().get(1).message,'replacement');
});
test('manual full health reconciliation preserves unchanged revision and detects missed edit',()=>{
 const f=fixture(1000),before=f.catalog.snapshot();
 assert.strictEqual(f.catalog.snapshot({forceReconcile:true}),before);
 f.edit(5,'manual health detected edit',false);
 const after=f.catalog.snapshot({forceReconcile:true});
 assert.equal(after.get(5).message,'manual health detected edit');
 assert.strictEqual(after.get(7),before.get(7));
 assert.deepEqual([...after.changesSince(before.revision)],[5]);
});
