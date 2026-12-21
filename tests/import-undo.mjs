import test from 'node:test';
import assert from 'node:assert/strict';
import {commitMusicBackup,undoMusicImport} from '../backup.js';
const key='sound_isle_v01_library', recovery='sound_isle_before_import_backup';
function setup(){
  const db={version:1,playlists:{},favorites:[],recent:[],processed:{},settings:{playback:{position:7}}};
  const incoming={playlists:{a:{id:'a',name:'导入',songs:[]}}};
  const map=new Map([[key,JSON.stringify(db)]]);
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  return {storage,db,incoming};
}
test('undo once, allowing background position saves',()=>{
  const {storage,db,incoming}=setup();
  const next=commitMusicBackup(storage,db,incoming),snap=storage.getItem(recovery);
  next.settings.playback={position:12};
  storage.setItem(key,JSON.stringify(next));
  assert.deepEqual(undoMusicImport(storage,next,snap),JSON.parse(snap).db);
  assert.throws(()=>undoMusicImport(storage,null,snap));
});
test('protect new edits, stale confirmations and unsaved UI changes',()=>{
  const {storage,db,incoming}=setup();
  const next=commitMusicBackup(storage,db,incoming),snap=storage.getItem(recovery);
  assert.throws(()=>undoMusicImport(storage,next,'old'));
  next.favorites.push('new');
  assert.throws(()=>undoMusicImport(storage,next,snap));
  storage.setItem(key,JSON.stringify(next));
  assert.throws(()=>undoMusicImport(storage,null,snap));
  assert.equal(storage.getItem(recovery),snap);
});
test('storage failure leaves recovery point intact',()=>{
  const {storage,db,incoming}=setup();
  const next=commitMusicBackup(storage,db,incoming),snap=storage.getItem(recovery);
  storage.setItem=()=>{throw Error('quota')};
  assert.throws(()=>undoMusicImport(storage,next,snap),/quota/);
  assert.equal(storage.getItem(recovery),snap);
});
