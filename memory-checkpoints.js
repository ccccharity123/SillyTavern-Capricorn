import {memoryBackupSnapshot} from './backup.js?v=4.8.0-rc.14';

// Local-only snapshots. These are not an authoritative archive or encrypted storage.
const DB='capricorn-memory-checkpoints-v1', TABLE='chats';
const AUTO='capricorn:memory-auto-checkpoint:v1:';
const encoder=new TextEncoder();
const ensure=(ok,message)=>{if(!ok)throw Error(message);};
const scopeKey=scope=>{ensure(typeof scope==='string'&&scope.length>0,'请先打开聊天');return scope;};
export function checkpointAutoEnabled(storage,scope){
  try{return !!scope&&storage().getItem(AUTO+scope)==='1';}catch{return false;}
}
export function setCheckpointAuto(storage,scope,enabled){
  const key=AUTO+scopeKey(scope),s=storage();
  if(enabled)s.setItem(key,'1');else s.removeItem(key);
  ensure((s.getItem(key)==='1')===enabled,'自动备份设置未保存');
}
export function createCheckpointThrottle(interval=600000,clock=Date.now){
  const tried=new Map();
  return scope=>{
    if(!scope)return false;
    const now=clock(),previous=tried.get(scope);
    if(previous!==undefined&&now>=previous&&now-previous<interval)return false;
    tried.delete(scope);tried.set(scope,now);
    if(tried.size>64)tried.delete(tried.keys().next().value);
    return true;
  };
}
function digest(text){
  const data=encoder.encode(text);let hash=2166136261;
  for(const byte of data)hash=Math.imul(hash^byte,16777619);
  return {bytes:data.length,checksum:(hash>>>0).toString(16).padStart(8,'0')};
}
export function createMemoryCheckpointStore(adapter,{maxVersions=3,maxBytes=12*1024*1024,maxSingle=6*1024*1024,clock=Date.now,id=()=>Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('')}={}){
  function bucket(scope,value){
    if(value===undefined)return [];
    ensure(value?.version===1&&value.scope===scope&&Array.isArray(value.rows)&&value.rows.length<=maxVersions,'本地备份目录异常，未修改原数据');
    const ids=new Set();
    for(const row of value.rows){
      ensure(typeof row?.id==='string'&&row.id&&!ids.has(row.id)&&Number.isFinite(row.at),'本地备份目录异常，未修改原数据');
      ids.add(row.id);
    }
    return value.rows;
  }
  function decode(scope,row){
    ensure(typeof row.text==='string'&&row.text.length<=maxSingle&&Number.isSafeInteger(row.bytes)&&row.bytes<=maxSingle,'备份容量或格式异常');
    const {bytes,checksum}=digest(row.text);
    ensure(bytes===row.bytes&&checksum===row.checksum,'本地备份校验失败');
    const value=JSON.parse(row.text,(key,val)=>{
      ensure(!['__proto__','prototype','constructor'].includes(key),'备份含不安全字段');return val;
    });
    ensure(value?.scope===scope,'备份不属于当前聊天');
    const snapshot=memoryBackupSnapshot(scope,value.data);
    ensure(Object.keys(snapshot.data.records).length===row.count,'备份摘要数量异常');
    return snapshot;
  }
  function summary(scope,row){
    let valid=true;
    try{decode(scope,row);}catch{valid=false;}
    return {id:row.id,at:row.at,count:valid?row.count:null,bytes:valid?row.bytes:null,valid};
  }
  return {
    async list(scope){scopeKey(scope);return bucket(scope,await adapter.read(scope)).map(row=>summary(scope,row));},
    async read(scope,checkpointId){
      scopeKey(scope);
      const row=bucket(scope,await adapter.read(scope)).find(row=>row.id===checkpointId);
      ensure(row,'备份不存在，请刷新列表');return decode(scope,row);
    },
    async save(scope,input){
      scopeKey(scope);ensure(input?.scope===scope,'备份不属于当前聊天');
      const snapshot=memoryBackupSnapshot(scope,input.data),text=JSON.stringify(snapshot),meta=digest(text);
      ensure(meta.bytes<=maxSingle&&meta.bytes<=maxBytes,'记忆超过本地备份容量，请使用手动统一导出');
      const row={id:id(),at:clock(),text,...meta,count:Object.keys(snapshot.data.records).length};
      return adapter.update(scope,old=>{
        const rows=bucket(scope,old);
        for(const previous of rows)decode(scope,previous);
        if(rows[0]?.text===text)return {result:{...summary(scope,rows[0]),created:false}};
        ensure(!rows.some(r=>r.id===row.id),'备份标识重复，请重试');
        const next=[row,...rows];let total=next.reduce((n,r)=>n+r.bytes,0);
        while(next.length>maxVersions||total>maxBytes)total-=next.pop().bytes;
        return {next:{version:1,scope,rows:next},result:{...summary(scope,row),created:true}};
      });
    },
    async remove(scope,checkpointId){
      scopeKey(scope);
      return adapter.update(scope,old=>{
        const rows=bucket(scope,old),next=rows.filter(row=>row.id!==checkpointId);
        ensure(next.length!==rows.length,'备份不存在，请刷新列表');
        return {next:{version:1,scope,rows:next},result:true};
      });
    },
    close(){adapter.close?.();}
  };
}
// A single read/write transaction per chat is required: no split read-modify-write.
export function createIndexedCheckpointAdapter(getIndexedDB){
  let database,opening,closed=false;
  async function open(){
    ensure(!closed,'本地备份已关闭');
    if(database)return database;
    if(!opening){
      opening=new Promise((resolve,reject)=>{
        const indexedDB=getIndexedDB();ensure(indexedDB,'当前环境不支持本地备份');
        const req=indexedDB.open(DB,1);let failed=false;
        const fail=()=>{failed=true;reject(req.error||Error('本地备份数据库无法打开'));};
        req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(TABLE))req.result.createObjectStore(TABLE);};
        req.onerror=fail;req.onblocked=()=>{failed=true;reject(Error('本地备份数据库被其他页面占用'));};
        req.onsuccess=()=>{
          const db=req.result;
          if(failed||closed){db.close();reject(Error('本地备份已关闭'));return;}
          database=db;
          db.onversionchange=()=>{db.close();if(database===db)database=undefined;};
          resolve(db);
        };
      }).finally(()=>{opening=undefined;});
    }
    return opening;
  }
  async function run(scope,change){
    const db=await open();ensure(!closed,'本地备份已关闭');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(TABLE,change?'readwrite':'readonly'),store=tx.objectStore(TABLE);
      let result,cause;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(cause||tx.error||Error('本地备份事务未完成'));
      const request=store.get(scope);
      request.onsuccess=()=>{
        try{
          if(!change){result=request.result;return;}
          const updated=change(request.result);result=updated.result;
          if(updated.next!==undefined)store.put(updated.next,scope);
        }catch(e){cause=e;tx.abort();}
      };
    });
  }
  return {read:scope=>run(scope),update:(scope,fn)=>run(scope,fn),close(){closed=true;database?.close();database=undefined;}};
}
