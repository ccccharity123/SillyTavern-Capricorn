import test from 'node:test';
import assert from 'node:assert/strict';
import {getRoleIdentity as role, getChatIdentity as chat} from '../host-context.js';

const characters = ['A.png','B.png'].map(avatar => ({name:'同名',avatar}));
const a = {characters,characterId:0,chatId:'同一聊天名'};
const b = {...a,characterId:1};
test('same display and chat names still have independent archives and playlists',()=>{
  assert.notEqual(chat(a).scope,chat(b).scope);
  assert.notEqual(role(a).id,role(b).id);
  assert.equal(chat(a).owner,'character:A.png');
  assert.equal(role(a).id,'avatar:A.png');
});
test('reordering cards preserves the original keys',()=>{
  const reordered={...b,characters:[...characters].reverse()};
  assert.deepEqual(chat(reordered).scope,chat(a).scope);
  assert.equal(role(reordered).id,role(a).id);
});
test('a branch changes only the chat scope',()=>{
  const branch={...a,getCurrentChatId:()=> 'branch'};
  assert.notEqual(chat(branch).scope,chat(a).scope);
  assert.equal(role(branch).id,role(a).id);
});
test('wait for a card when the name is ambiguous',()=>{
  const pending={characters,name2:'同名',chatId:'chat'};
  assert.equal(role(pending),null);
  assert.equal(chat(pending).scope,'');
  assert.equal(role({...pending,character_id:0}).id,role(a).id);
});
test('group zero and false group sentinel are distinct',()=>{
  assert.equal(role({...a,group_id:0}).id,'group:0');
  assert.equal(chat({...a,groupId:false}).owner,chat(a).owner);
});
test('unique name can recover an avatar, missing avatars use separate indices',()=>{
  assert.equal(role({characters:[characters[0]],name2:'同名'}).id,role(a).id);
  const cards=characters.map(()=>({name:'同名',avatar:'none'}));
  assert.notEqual(role({...a,characters:cards}).id,role({...b,characters:cards}).id);
});
test('explicit unselected-card sentinel never reuses stale host context',()=>{
  for(const value of [-1,'-1']){
    assert.equal(role({...a,characterId:value,character:characters[0],name2:'同名'}),null);
    assert.equal(chat({...a,characterId:value}).scope,'');
    assert.equal(role({...a,groupId:value}).id,role(a).id);
  }
});
test('pending selected card does not fall back to the previous card',()=>{
  const pending={characterId:2,characters:{0:characters[0]},character:characters[0],name2:'同名',chatId:'chat'};
  assert.equal(role(pending),null);
  assert.equal(chat(pending).scope,'');
  assert.equal(role({...pending,characters:{...pending.characters,2:characters[1]}}).id,role(b).id);
});
test('conflicting known host display name waits for switch to settle',()=>{
  const cards=[{name:'甲',avatar:'a.png'},{name:'乙',avatar:'b.png'}];
  const switching={characterId:1,characters:cards,name2:'甲',chatId:'chat'};
  assert.equal(role(switching),null);
  assert.equal(chat(switching).scope,'');
  assert.equal(role({...switching,name2:'乙'}).id,'avatar:b.png');
  assert.equal(role({...switching,name2:'别名'}).id,'avatar:b.png');
});
