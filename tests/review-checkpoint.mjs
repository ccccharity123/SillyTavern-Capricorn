import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewCheckpoint,recoverReviewCheckpoints} from '../review-checkpoint.js';

function fixture(){
 const data=new Map();
 const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 return {data,storage,store:createReviewCheckpoint(()=>storage)};
}
const draft={chat:'A',key:'3:AABBCCDD',id:3,content:'原摘要',draftTitle:'新标题',draftContent:'手工修改'};
function recover(rows,overrides={}){
 return recoverReviewCheckpoints('A',rows,{sourceAt:id=>({message_id:id,message:'原摘要'}),sourceKey:()=>draft.key,extract:m=>m,...overrides});
}
test('draft persists across an instance restart and returns only to pending review',()=>{
 const {store,storage}=fixture();
 assert.equal(store.save(draft),true);
 const restarted=createReviewCheckpoint(()=>storage);
 const result=recover(restarted.read('A').rows);
 assert.deepEqual(result.recovered,[draft]);
 assert.deepEqual(restarted.read('B').rows,[]);
 assert.equal(result.resolved.length,0);
});
test('old branch, missing source or mismatched extracted tag is inactive but preserved',()=>{
 const {store}=fixture();store.save(draft);
 for(const overrides of [{sourceKey:()=> '3:FFFFFFFF'},{sourceAt:()=>undefined},{extract:()=> '另一个摘要'}]){
  const result=recover(store.read('A').rows,overrides);
  assert.deepEqual(result.recovered,[]);
  assert.deepEqual(result.inactive,[draft.key]);
 }
 assert.equal(store.read('A').rows.length,1);
 assert.deepEqual(recover(store.read('A').rows).recovered,[draft]);
});
test('deleted and confirmed records never re-enter review; conflicting confirmed record stays inactive',()=>{
 const {store}=fixture();store.save(draft);const rows=store.read('A').rows;
 assert.deepEqual(recover(rows,{deleted:{[draft.key]:true}}).resolved,[draft.key]);
 assert.deepEqual(recover(rows,{records:{[draft.key]:{title:draft.draftTitle,content:draft.draftContent}}}).resolved,[draft.key]);
 const conflict=recover(rows,{records:{[draft.key]:{title:'other',content:'other'}}});
 assert.deepEqual(conflict.recovered,[]);assert.deepEqual(conflict.inactive,[draft.key]);
});
test('malformed persisted journal is not overwritten, explicit scope clear only affects that chat',()=>{
 const {store,data}=fixture();store.save(draft);store.save({...draft,chat:'B'});
 const key=[...data.keys()][0];data.set(key,'malformed');
 assert.equal(store.read('A').ok,false);assert.equal(store.save(draft),false);
 assert.equal(data.get(key),'malformed');assert.equal(store.clear('A'),true);
 assert.equal(store.read('B').rows.length,1);
});
test('quota rejection preserves preceding draft, capacity limit never silently evicts',()=>{
 const {store,storage}=fixture();assert.equal(store.save(draft),true);
 assert.equal(store.save({...draft,draftContent:'x'.repeat(600000)}),false);
 assert.equal(store.read('A').rows[0].draftContent,draft.draftContent);
 storage.setItem=()=>{throw Error('quota')};
 assert.equal(store.save({...draft,draftContent:'new'}),false);
 assert.equal(store.read('A').rows[0].draftContent,draft.draftContent);
});
test('same-floor branch drafts independent and exact removal preserves other chat',()=>{
 const {store}=fixture();
 store.save(draft);store.save({...draft,key:'3:99999999',draftContent:'另一个分支'});store.save({...draft,chat:'B'});
 assert.equal(store.read('A').rows.length,2);
 assert.equal(store.remove('A',draft.key),true);
 assert.equal(store.read('A').rows[0].key,'3:99999999');
 assert.equal(store.read('B').rows.length,1);
});
test('malformed scope/key and unavailable storage fail safely',()=>{
 const {store}=fixture();
 assert.equal(store.save({...draft,chat:''}),false);
 assert.equal(store.save({...draft,key:'4:AABBCCDD'}),false);
 const unavailable=createReviewCheckpoint(()=>{throw Error('denied')});
 assert.equal(unavailable.save(draft),false);
 assert.equal(unavailable.read('A').ok,false);
});
