import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createMessageCatalog} from '../message-catalog.js';
import {createMemoryData} from '../memory-data.js';
import {createCorpusRevision} from '../corpus-revision.js';
import {createSummaryStatistics} from '../memory-route.js';

const cfg={weaveMode:'smart',weaveKinds:['人物','事件'],layers:true};
function fixture(){
 let scope='A',now=0;
 const eventSource=new EventEmitter(), eventTypes=Object.fromEntries(['CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED'].map(k=>[k,k]));
 const host={chat:[{mes:'original',is_user:false}],eventSource,eventTypes};
 const hash=text=>text==='original'?'AABBCCDD':String(text);
 const catalog=createMessageCatalog({context:()=>host,scope:()=>scope,last:()=>host.chat.length-1,
   read:(start,end)=>host.chat.slice(start,end+1).flatMap((m,i)=>m.is_user?[]:[{message_id:start+i,message:m.mes}])});
 const memory=createMemoryData(hash);
 const data={records:{'0:AABBCCDD':{sourceMessage:0,sourceHash:'AABBCCDD',title:'event',content:'old summary'}},archiveUI:{}};
 return {data,host,memory,scope:v=>scope=v,view:(value=data,excludeFloor)=>memory.read({scope,chatId:'chat',source:catalog.snapshot(),data:value,now:now+=100,excludeFloor}),
 append(m){host.chat.push(m);eventSource.emit('MESSAGE_RECEIVED',host.chat.length-1);},
 edit(m){host.chat[0].mes=m;eventSource.emit('MESSAGE_EDITED',0);}};
}
test('plain appended assistant message changes source revision but preserves corpus version',()=>{
 const f=fixture(),revision=createCorpusRevision('session');
 const first=f.view(),token=revision(first,cfg);
 assert.ok(token);
 f.append({mes:'unstructured body without memory tags',is_user:false});
 const second=f.view();
 assert.notEqual(first.messageRevision,second.messageRevision);
 assert.equal(revision(second,cfg),token);
 f.append({mes:'user input',is_user:true});
 assert.equal(revision(f.view(),cfg),token);
});
test('source edit invalidates previous active summary and corpus version',()=>{
 const f=fixture(),revision=createCorpusRevision('session');
 const prior=revision(f.view(),cfg);
 f.edit('different');
 const view=f.view();assert.equal(Object.keys(view.summaries()).length,0);
 assert.notEqual(revision(view,cfg),prior);
});
test('manual summary, metadata and settings edits invalidate index without source changes',()=>{
 const f=fixture(),revision=createCorpusRevision('session');
 const before=revision(f.view(),cfg);
 const row={...f.data.records['0:AABBCCDD'],content:'manual edit'};
 const data={...f.data,records:{'0:AABBCCDD':row}};
 const edited=revision(f.view(data),cfg);
 assert.notEqual(edited,before);
 const withMeta={...data,archiveUI:{meta:{'0:AABBCCDD':{chapter:'冬日篇'}}}};
 const tagged=revision(f.view(withMeta),cfg);assert.notEqual(tagged,edited);
 assert.notEqual(revision(f.view(withMeta),{...cfg,layers:false}),tagged);
});
test('re-entered chat never reuses a token after data-cache scope reset',()=>{
 const f=fixture(),revision=createCorpusRevision('session'),first=revision(f.view(),cfg);
 // Simulate a different chat that only uses legacy memory, so its index
 // version is never requested.
 const other=f.memory.read({scope:'B',chatId:'chat',messages:[],data:{}});
 assert.equal(other.messageRevision,undefined);
 const next=f.view();
 assert.notEqual(revision(next,cfg),first);
});
test('swipe view and untrusted legacy arrays never reuse a persisted index',()=>{
 const f=fixture(),revision=createCorpusRevision('session');
 assert.equal(revision(f.view(f.data,0),cfg),null);
 const legacy=f.memory.read({scope:'A',chatId:'chat',messages:[],data:{}});
 assert.equal(revision(legacy,cfg),null);
});
test('summary projection floor changes update statistics revision even with identical text',()=>{
 const stats=createSummaryStatistics(),row={title:'a',content:'b',sourceMessage:1};
 stats.reconcile({k:row});const before=stats.read();
 stats.reconcile({k:{...row,sourceMessage:2}});
 assert.equal(stats.read().estimate,before.estimate);
 assert.ok(stats.read().revision>before.revision);
});
