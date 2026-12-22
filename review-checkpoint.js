// Local review-only data. Never writes to the chat archive or worldbook.
const PREFIX='capricorn:review-checkpoint:v1:';
const MAX_CHARS=512*1024, MAX_ROWS=128;
const validScope=scope=>typeof scope==='string'&&scope.length>0;
const storageKey=scope=>PREFIX+encodeURIComponent(scope);
function valid(row){
  return !!row&&Number.isSafeInteger(row.id)&&row.id>=0&&
    typeof row.key==='string'&&new RegExp('^'+row.id+':[a-f0-9]{8}$','i').test(row.key)&&
    typeof row.content==='string'&&row.content.length>0&&
    (row.draftTitle===undefined||typeof row.draftTitle==='string')&&
    (row.draftContent===undefined||typeof row.draftContent==='string');
}
export function createReviewCheckpoint(getStorage){
  function read(scope){
    if(!validScope(scope))return {ok:false,rows:[]};
    try{
      const storage=getStorage();
      if(!storage)throw Error('storage unavailable');
      const raw=storage.getItem(storageKey(scope));
      if(raw===null)return {ok:true,rows:[]};
      if(raw.length>MAX_CHARS)throw Error('checkpoint capacity');
      const value=JSON.parse(raw);
      if(value?.version!==1||value.scope!==scope||!Array.isArray(value.rows)||
         value.rows.length>MAX_ROWS||!value.rows.every(valid)||
         new Set(value.rows.map(r=>r.key)).size!==value.rows.length)throw Error('invalid checkpoint');
      return {ok:true,rows:value.rows};
    }catch{return {ok:false,rows:[]};}
  }
  function write(scope,rows){
    try{
      const storage=getStorage();
      if(!storage||!validScope(scope)||rows.length>MAX_ROWS)return false;
      if(!rows.length){storage.removeItem(storageKey(scope));return true;}
      const raw=JSON.stringify({version:1,scope,rows});
      if(raw.length>MAX_CHARS)return false;
      storage.setItem(storageKey(scope),raw);
      return true;
    }catch{return false;}
  }
  function save(candidate){
    if(!validScope(candidate?.chat)||!valid(candidate))return false;
    const {chat,key,id,content,draftTitle,draftContent}=candidate;
    const current=read(chat);
    if(!current.ok)return false;
    const previous=current.rows.find(row=>row.key===key);
    const row={key,id,content,draftTitle,draftContent};
    if(previous&&JSON.stringify(previous)===JSON.stringify(row))return true;
    return write(chat,[...current.rows.filter(r=>r.key!==key),row]);
  }
  function remove(scope,key){
    const current=read(scope);
    return current.ok&&(!current.rows.some(r=>r.key===key)||write(scope,current.rows.filter(r=>r.key!==key)));
  }
  function clear(scope){
    return validScope(scope)&&write(scope,[]);
  }
  return {read,save,remove,clear};
}

// No automatic commit. Only return candidates whose current source and exact
// extracted summary agree. Deleted/rejected keys must never re-enter the queue.
export function recoverReviewCheckpoints(scope,rows,{sourceAt,sourceKey,extract,records={},deleted={}}){
  const recovered=[],resolved=[],inactive=[];
  for(const row of rows){
    if(deleted[row.key]||records[row.key]&&
       records[row.key].title===(row.draftTitle??'').trim()&&
       records[row.key].content===(row.draftContent??row.content).trim()){
      resolved.push(row.key);continue;
    }
    const message=sourceAt(row.id);
    if(records[row.key]||!message||sourceKey(message)!==row.key||extract(String(message.message??''))!==row.content){
      inactive.push(row.key);continue;
    }
    recovered.push({...row,chat:scope});
  }
  return {recovered,resolved,inactive};
}
