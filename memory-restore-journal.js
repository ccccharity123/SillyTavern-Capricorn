// Local, bounded undo journal for memory import only. No original chat body,
// playback, appearance, or derived indexes are written by this module.
const PREFIX='capricorn:memory-restore:v1:';
const ROOTS=['records','deletedKeys','settings','archiveUI','restoreUndoKeys'];
const MAX_CHARS=1024*1024, MAX_CHANGES=20000;
const bad=new Set(['__proto__','constructor','prototype']);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validScope=s=>typeof s==='string'&&s.length>0;
const storageKey=s=>PREFIX+encodeURIComponent(s);
const clone=v=>JSON.parse(JSON.stringify(v));
const same=(a,b)=>{
  if(a===b)return true;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  if(!object(a)||!object(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&same(a[k],b[k]));
};
const slot=(o,k)=>object(o)&&own(o,k)&&o[k]!==undefined?{exists:true,value:o[k]}:{exists:false};
const equalSlot=(a,b)=>a.exists===b.exists&&(!a.exists||same(a.value,b.value));
function get(root,path){
  let node=root;
  for(const key of path.slice(0,-1)){
    if(!object(node)||!own(node,key))return {exists:false,blocked:true};
    node=node[key];
    if(!object(node))return {exists:false,blocked:true};
  }
  return slot(node,path[path.length-1]);
}
function safePath(path){
  return Array.isArray(path)&&path.length>=1&&path.length<=6&&ROOTS.includes(path[0])&&
    path.every(k=>typeof k==='string'&&k.length>0&&!bad.has(k));
}
function validSlot(s){return object(s)&&typeof s.exists==='boolean'&&(s.exists?own(s,'value'):!own(s,'value'));}
export function memoryRestoreChanges(before,after){
  const changes=[];
  function visit(a,b,path){
    if(equalSlot(a,b))return;
    if(!safePath(path))throw Error('记忆撤销路径不安全');
    if(a.exists&&b.exists&&object(a.value)&&object(b.value)&&path.length<4){
      for(const key of new Set([...Object.keys(a.value),...Object.keys(b.value)])){
        visit(slot(a.value,key),slot(b.value,key),[...path,key]);
      }
    }else changes.push({path,before:clone(a),after:clone(b)});
    if(changes.length>MAX_CHANGES)throw Error('本次记忆导入差量过大，请分批恢复');
  }
  for(const key of ROOTS)visit(slot(before,key),slot(after,key),[key]);
  return changes;
}
function validateChanges(changes){
  if(!Array.isArray(changes)||!changes.length||changes.length>MAX_CHANGES)return false;
  const paths=new Set();
  for(const c of changes){
    if(!c||!safePath(c.path)||!validSlot(c.before)||!validSlot(c.after)||equalSlot(c.before,c.after))return false;
    const key=JSON.stringify(c.path);
    if(paths.has(key))return false;
    paths.add(key);
  }
  // No overlapping ancestors: only disjoint fields may be rolled back.
  return changes.every(c=>!c.path.slice(1).some((_,i)=>paths.has(JSON.stringify(c.path.slice(0,i+1)))));
}
export function planMemoryUndo(current,changes){
  if(!validateChanges(changes))throw Error('记忆撤销记录无效');
  const apply=[],conflicts=[];
  for(const c of changes){
    const value=get(current,c.path);
    if(value.blocked)conflicts.push(c.path);
    else if(equalSlot(value,c.before))continue;
    else if(equalSlot(value,c.after))apply.push(c);
    else conflicts.push(c.path);
  }
  if(conflicts.length)return {changed:0,conflicts:conflicts.length,next:current};
  if(!apply.length)return {changed:0,conflicts:0,next:current};
  // Copy only touched branches. Unrelated current edits and unknown fields remain.
  const next={...current};
  for(const c of apply){
    let node=next;
    for(const key of c.path.slice(0,-1)){
      node[key]={...(object(node[key])?node[key]:{})};
      node=node[key];
    }
    const key=c.path[c.path.length-1];
    if(c.before.exists)node[key]=clone(c.before.value);else delete node[key];
  }
  return {changed:apply.length,conflicts:0,next};
}
export function createMemoryRestoreJournal(getStorage,clock=Date.now){
  function read(scope){
    if(!validScope(scope))throw Error('请先打开聊天');
    const storage=getStorage();
    if(!storage)throw Error('本地撤销存储不可用');
    const raw=storage.getItem(storageKey(scope));
    if(raw===null)return null;
    if(raw.length>MAX_CHARS)throw Error('记忆撤销记录超限');
    const data=JSON.parse(raw,(key,value)=>{if(bad.has(key))throw Error('记忆撤销记录包含不安全字段');return value;});
    if(data?.version!==1||data.scope!==scope||!Number.isFinite(data.at)||!validateChanges(data.changes))throw Error('记忆撤销记录损坏，请先核对或清除本聊天撤销记录');
    return {raw,data};
  }
  function capture(scope,before,after){
    const changes=memoryRestoreChanges(before,after);
    if(!changes.length)return null;
    const prior=read(scope);
    const raw=JSON.stringify({version:1,scope,at:clock(),changes});
    if(raw.length>MAX_CHARS)throw Error('本次记忆导入撤销差量超过本地容量，请分批恢复');
    JSON.parse(raw,(key,value)=>{if(bad.has(key))throw Error('记忆撤销记录包含不安全字段');return value;});
    if(!validateChanges(changes))throw Error('记忆撤销差量无效');
    const storage=getStorage(),key=storageKey(scope);
    storage.setItem(key,raw);
    if(storage.getItem(key)!==raw)throw Error('记忆撤销记录保存未确认');
    // Also validate the persisted result, including unsafe fields.
    read(scope);
    return {raw,previous:prior?.raw??null};
  }
  function previous(scope,ticket){
    const storage=getStorage(),key=storageKey(scope);
    if(storage.getItem(key)!==ticket.raw)return false;
    if(ticket.previous===null)storage.removeItem(key);else storage.setItem(key,ticket.previous);
    return storage.getItem(key)===ticket.previous;
  }
  function clear(scope,expected){
    if(!validScope(scope))throw Error('请先打开聊天');
    const storage=getStorage(),key=storageKey(scope);
    if(expected!==undefined&&storage.getItem(key)!==expected)throw Error('撤销记录已变化，请重新确认');
    storage.removeItem(key);
    if(storage.getItem(key)!==null)throw Error('撤销记录清理未确认');
    return true;
  }
  const raw=scope=>{if(!validScope(scope))throw Error('请先打开聊天');return getStorage().getItem(storageKey(scope));};
  return {read,capture,previous,clear,raw};
}

// Do not resurrect an explicitly undone imported summary from a stale legacy
// worldbook projection. The original source remains eligible for manual review.
export function suppressUndoneProjection(data,key){
  return own(data?.restoreUndoKeys||{},key)&&data.restoreUndoKeys[key]===true;
}
export function markUndoneImports(current,next){
  const removed=Object.keys(current.records||{}).filter(key=>!own(next.records||{},key));
  if(!removed.length)return next;
  return {...next,restoreUndoKeys:{...next.restoreUndoKeys,...Object.fromEntries(removed.map(key=>[key,true]))}};
}
