import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryRestoreJournal,planMemoryUndo,memoryRestoreChanges,suppressUndoneProjection} from '../memory-restore-journal.js';
import {restoreMemoryBackup,undoMemoryRestore,memoryBackupSnapshot,mergeMemoryBackup} from '../backup.js';
const a='1:AABBCCDD',b='2:11223344',c='3:EEEEFFFF';
const row=(floor,hash,content)=>({sourceMessage:floor,sourceHash:hash,title:'summary',content});
function fixture(){
 const initial={records:{[a]:row(1,'AABBCCDD','existing')},deletedKeys:{},settings:{vectorUrl:'local',weaveMode:'smart'},archiveUI:{meta:{},history:{},trash:{},batches:[],dossier:[],traceHidden:{},weavePins:[],conflictReviewed:[]},weave:{original:true},unknown:'keep'};
 let live=structuredClone(initial),scope='A',writes=0;
 const map=new Map(), storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const journal=createMemoryRestoreJournal(()=>storage,()=>123);
 const access={getIdentity:()=>({scope}),read:()=>live,write:async next=>{writes++;live=structuredClone(next);},persist:async()=>{},journal};
 const payload={scope:'A',data:{records:{[a]:row(1,'AABBCCDD','conflicting'),[b]:row(2,'11223344','imported')},archiveUI:{meta:{[b]:{star:true}}}}};
 return {initial,storage,journal,access,payload,get:()=>live,scope:v=>scope=v,writes:()=>writes};
}
test('pre-write journal, merge and undo preserve existing records and unrelated edits',async()=>{
 const f=fixture(),originalWrite=f.access.write;
 f.access.write=async next=>{assert.ok(f.journal.read('A'));await originalWrite(next);};
 const report=await restoreMemoryBackup(f.payload,f.access);
 assert.equal(report.recordsAdded,1);assert.equal(report.conflicts,1);
 const saved=f.journal.read('A');
 assert.equal(f.get().records[a].content,'existing');
 f.get().records[c]=row(3,'EEEEFFFF','later');f.get().weave={newCache:true};f.get().unknown='new';
 const reverted=await undoMemoryRestore(saved.raw,f.access);
 assert.ok(reverted.changed);assert.equal(f.get().records[b],undefined);
 assert.equal(f.get().records[c].content,'later');assert.deepEqual(f.get().weave,{newCache:true});
 assert.equal(f.get().unknown,'new');assert.equal(f.get().settings.vectorUrl,'local');
 assert.equal(suppressUndoneProjection(f.get(),b),true);assert.equal(f.get().deletedKeys[b],undefined);
 assert.equal(f.journal.read('A'),null);
});
test('subsequent modification of imported record prevents entire rollback',async()=>{
 const f=fixture();await restoreMemoryBackup(f.payload,f.access);
 const saved=f.journal.read('A');f.get().records[b].content='user edit';
 const prior=JSON.stringify(f.get());
 await assert.rejects(undoMemoryRestore(saved.raw,f.access),/已被修改/);
 assert.equal(JSON.stringify(f.get()),prior);assert.equal(f.journal.read('A').raw,saved.raw);
});
test('storage quota failure stops before host write and preserves previous data',async()=>{
 const f=fixture();f.storage.setItem=()=>{throw Error('quota');};
 await assert.rejects(restoreMemoryBackup(f.payload,f.access),/quota/);
 assert.equal(f.writes(),0);assert.deepEqual(f.get(),f.initial);
});
test('failed persist with fully written data restores before and prior checkpoint',async()=>{
 const f=fixture();await restoreMemoryBackup(f.payload,f.access);
 const previous=f.journal.read('A').raw,prior=structuredClone(f.get());
 let attempts=0;f.access.persist=async()=>{if(++attempts===1)throw Error('persist failed');};
 await assert.rejects(restoreMemoryBackup({scope:'A',data:{records:{[c]:row(3,'EEEEFFFF','other')}}},f.access),/persist failed/);
 assert.deepEqual(f.get(),prior);assert.equal(f.journal.read('A').raw,previous);
});
test('interrupt after partial write retains checkpoint; exact applied changes can be undone',async()=>{
 const f=fixture(),normal=f.access.write;
 f.access.write=async next=>{f.get().records[b]=next.records[b];throw Error('partial write');};
 await assert.rejects(restoreMemoryBackup(f.payload,f.access),/partial write/);
 assert.equal(f.get().records[b].content,'imported');
 const saved=f.journal.read('A');assert.ok(saved);
 f.access.write=normal;
 await undoMemoryRestore(saved.raw,f.access);
 assert.equal(f.get().records[b],undefined);assert.equal(f.get().records[a].content,'existing');
});
test('scope switch never rolls back wrong chat and checkpoint remains bound to original scope',async()=>{
 const f=fixture();f.access.write=async()=>{f.scope('B');throw Error('switch');};
 await assert.rejects(restoreMemoryBackup(f.payload,f.access),/switch/);
 const saved=f.journal.read('A');assert.ok(saved);
 assert.equal(f.journal.read('B'),null);
 await assert.rejects(undoMemoryRestore(saved.raw,f.access),/已变化/);
});
test('stale confirmation and repeated import without changes preserve last valid checkpoint',async()=>{
 const f=fixture();await restoreMemoryBackup(f.payload,f.access);
 const saved=f.journal.read('A');
 assert.equal((await restoreMemoryBackup(f.payload,f.access)).changed,false);
 assert.equal(f.journal.read('A').raw,saved.raw);
 await assert.rejects(undoMemoryRestore('old',f.access),/已变化/);
 assert.equal(f.journal.read('A').raw,saved.raw);
});
test('damaged journal prevents overwrite; manual scoped clear does not change another chat',async()=>{
 const f=fixture();await restoreMemoryBackup(f.payload,f.access);
 const saved=f.journal.read('A');f.journal.capture('B',{}, {records:{[b]:row(2,'11223344','B')}});
 f.storage.setItem('capricorn:memory-restore:v1:A','broken');
 await assert.rejects(restoreMemoryBackup({scope:'A',data:{records:{[c]:row(3,'EEEEFFFF','other')}}},f.access));
 f.journal.clear('A');assert.equal(f.journal.read('A'),null);assert.ok(f.journal.read('B'));
 assert.ok(saved);
});
test('missing ancestor, partial conflict and unsafe path never recreate unrelated deleted data',()=>{
 const changes=memoryRestoreChanges({records:{[a]:{content:'old'}}},{records:{[a]:{content:'new'}}});
 assert.equal(planMemoryUndo({},changes).conflicts,1);
 assert.throws(()=>planMemoryUndo({},[{path:['records','__proto__'],before:{exists:false},after:{exists:true,value:1}}]),/无效/);
});
test('undo projection protection round trips in unified backups without a deletion marker',()=>{
 const raw={records:{},restoreUndoKeys:{[b]:true}};
 const snapshot=memoryBackupSnapshot('A',raw);
 const restored=mergeMemoryBackup({},snapshot.data);
 assert.equal(suppressUndoneProjection(restored,b),true);
 assert.equal(restored.deletedKeys[b],undefined);
});
test('clear requires the same raw record so a stale confirmation cannot discard a newer checkpoint',async()=>{
 const f=fixture();await restoreMemoryBackup(f.payload,f.access);
 const old=f.journal.raw('A');
 await restoreMemoryBackup({scope:'A',data:{records:{[c]:row(3,'EEEEFFFF','other')}}},f.access);
 assert.notEqual(f.journal.raw('A'),old);
 assert.throws(()=>f.journal.clear('A',old),/已变化/);
 assert.ok(f.journal.read('A'));
});
