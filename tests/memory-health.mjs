import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectMemoryHealth,checkpointHealth,storageHealth} from '../memory-health.js';
const a='1:AAAAAAAA',b='2:BBBBBBBB',c='3:CCCCCCCC';
const row=(content,sourceMessage,sourceHash)=>({content,sourceMessage,sourceHash,title:'标题'});
test('health separates manual, valid, legacy inference, old branch and deleted',()=>{
 const data={records:{[a]:row('same',1,'AAAAAAAA'),[b]:row('same',undefined,undefined),[c]:row('old',3,'CCCCCCCC'),
 manual:{content:'manual'}, '5:EEEEEEEE':row('deleted',5,'EEEEEEEE')},deletedKeys:{'5:EEEEEEEE':true}};
 const before=structuredClone(data);
 const result=inspectMemoryHealth(data,f=>({1:a,2:b,3:'3:DDDDDDDD'})[f],{trusted:true});
 assert.deepEqual(data,before);
 assert.equal(result.totals.active,2);assert.equal(result.totals.manual,1);assert.equal(result.totals.inferredSource,1);
 assert.equal(result.totals.oldVersion,1);assert.equal(result.totals.deleted,1);
 assert.equal(result.totals.duplicateGroups,1);assert.equal(result.totals.invalid,0);
});
test('missing sources require trusted host snapshot, old versions remain merely candidates',()=>{
 const data={records:{[a]:row('a',1,'AAAAAAAA'),[b]:row('b',2,'BBBBBBBB')}};
 const source=f=>f===1?'1:FFFFFFFF':undefined;
 assert.equal(inspectMemoryHealth(data,source).totals.unverifiedSource,1);
 const r=inspectMemoryHealth(data,source,{trusted:true});
 assert.equal(r.totals.missingSource,1);assert.equal(r.totals.oldVersion,1);
});
test('malformed records and metadata reported without throwing or touching tombstones',()=>{
 const data={records:{[a]:null,[b]:row('x',9,'BBBBBBBB'),[c]:row('  ',3,'CCCCCCCC'),'4:not-hash':{content:'x'}},deletedKeys:{x:'yes'},archiveUI:{meta:{x:null},history:[]}};
 const r=inspectMemoryHealth(data,()=>undefined);
 assert.equal(r.totals.invalid,4);assert.equal(r.totals.invalidMetadata,3);
});
test('orphan metadata ignores records, history, trash and retained deletion/undo flags',()=>{
 const data={records:{manual:{content:'x'}},deletedKeys:{deleted:true},restoreUndoKeys:{undo:true},archiveUI:{meta:Object.fromEntries(['manual','history','trash','deleted','undo','orphan'].map(k=>[k,{}])),history:{history:[{}]},trash:{trash:{}}}};
 const r=inspectMemoryHealth(data,()=>undefined);
 assert.equal(r.totals.orphanMetadata,1);assert.ok(r.issues.some(i=>i.key==='orphan'));
 assert.equal(r.historyCount,1);assert.equal(r.trashCount,1);
});
test('large synthetic audit bounds samples and caches floor lookup across revisions',()=>{
 const records={};let reads=0;
 for(let i=0;i<50000;i++)records[i+':AAAAAAAA']=row('相同正文',i,'AAAAAAAA');
 records['0:BBBBBBBB']=row('old',0,'BBBBBBBB');
 const r=inspectMemoryHealth({records},f=>{reads++;return f+':AAAAAAAA';},{trusted:true});
 assert.equal(reads,50000);assert.equal(r.totals.active,50000);assert.equal(r.totals.oldVersion,1);
 assert.equal(r.totals.duplicateRecords,50000);assert.ok(r.issues.length<=120);assert.ok(r.textBytes>50000*4);
});
test('storage estimate explicitly distinguishes unavailable and origin quota',()=>{
 assert.equal(storageHealth(undefined).status,'unavailable');assert.equal(storageHealth({usage:0,quota:0}).status,'unavailable');
 assert.equal(storageHealth({usage:80,quota:100}).status,'warning');assert.equal(storageHealth({usage:90,quota:100}).status,'high');
 assert.equal(storageHealth({usage:10,quota:100}).status,'ok');
});
test('backup health does not count damaged versions as verified bytes',()=>{
 assert.deepEqual(checkpointHealth([{valid:true,bytes:100},{valid:false,bytes:500}]),{status:'corrupt',versions:2,valid:1,knownBytes:100});
 assert.equal(checkpointHealth(undefined).status,'unavailable');
});
