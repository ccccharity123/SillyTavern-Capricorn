// Explicit local opt-in. Secrets never enter chat variables, backups or diagnostics.
import { normalizeVectorKey, vectorEndpoint } from './migration.js?v=4.8.11';
const prefix = 'capricorn-vector-credential-v2:';
export function credentialScope(value) {
  try { return vectorEndpoint(value).href; } catch { return ''; }
}
export function createVectorCredentials(host = globalThis) {
  const memory = new Map();
  function storage(kind) { try { return host[kind]; } catch { return null; } }
  function read(kind, key) { try { return storage(kind)?.getItem(key) || ''; } catch { return ''; } }
  function get(url) {
    const scope=credentialScope(url);
    if(!scope)return {key:'',remember:false,source:'none'};
    if(memory.has(scope))return {...memory.get(scope)};
    const name=prefix+scope, local=read('localStorage',name), session=read('sessionStorage',name);
    if(local)return {key:local,remember:true,source:'local'};
    if(session)return {key:session,remember:false,source:'session'};
    return {key:'',remember:false,source:'none'};
  }
  function save(url,raw,remember=false) {
    const scope=credentialScope(url), key=normalizeVectorKey(raw);
    if(!scope){if(key)throw Error('请先填写有效向量接口');return get(url);}
    const name=prefix+scope, local=storage('localStorage'), session=storage('sessionStorage');
    if(remember&&key){
      // Fail visibly rather than silently claiming persistence in a restricted WebView.
      try {if(!local)throw Error();local.setItem(name,key);if(local.getItem(name)!==key)throw Error();}
      catch{throw Error('本机存储不可用，无法记住密钥，请取消记住后保存');}
    }else{
      try{local?.removeItem(name);}catch{throw Error('无法清除已保存的密钥，请检查本机存储权限');}
    }
    let source=remember&&key?'local':key?'memory':'none';
    try{
      if(key&&!remember&&session){session.setItem(name,key);source='session';}
      else session?.removeItem(name);
    }catch{/* In-memory session fallback only. */}
    const result={key,remember:!!(remember&&key),source};
    memory.set(scope,result);
    return {...result};
  }
  // Legacy key had no endpoint scope. Only offer it in the settings form;
  // never use it automatically for a request against a newly chosen endpoint.
  function legacy() {return read('sessionStorage','capricorn-vector-key');}
  function clearLegacy(){try{storage('sessionStorage')?.removeItem('capricorn-vector-key');}catch{}}
  return {get,save,legacy,clearLegacy};
}
