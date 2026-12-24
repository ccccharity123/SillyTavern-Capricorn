// Diagnostic uses the same fetch and auth path as normal embeddings, with fixed public text.
import {embedBatch,normalizeVectorKey,vectorEndpoint} from './migration.js?v=4.8.11';
import {vectorFailure} from './vector-health.js?v=4.8.11';

const testText='Capricorn connection test';
function safeText(value,key){
  let text=String(value??'');
  for(const secret of [key, key?encodeURIComponent(key):''])if(secret)text=text.split(secret).join('[已隐藏]');
  return text
    .replace(/Bearer\s+[^\s,;"']+/gi,'Bearer [已隐藏]')
    .replace(/(?:sk|sf|api)[-_][\w.-]{8,}/gi,'[已隐藏]')
    .replace(/[A-Za-z0-9_=-]{24,}/g,'[已隐藏]')
    .replace(/https?:\/\/[^\s"'<>]+/gi,'[地址已隐藏]')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g,' ')
    .slice(0,240);
}
function responseInfo(response,key,report){
  report.push('HTTP 状态：'+response.status);
  const type=response.headers?.get('content-type')||'';
  const mime=type.split(';')[0].trim();
  if(/^[a-z]+\/[a-z0-9.+-]+$/i.test(mime))report.push('响应类型：'+mime);
  // Only a structured JSON error, never echo a proxy HTML page or arbitrary body.
  if(response.ok||!mime.includes('json'))return;
  return (async()=>{
    try {
      const body=await response.clone().json();
      const error=body?.error;
      const code=body?.code??error?.code;
      if(typeof code==='number'&&Number.isFinite(code)||typeof code==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(code))
        report.push('服务错误码：'+safeText(code,key));
      const message=body?.message??error?.message??(typeof error==='string'?error:null);
      if(typeof message==='string')report.push('服务提示：'+safeText(message,key));
    }catch{report.push('服务错误详情不可读取');}
  })();
}
export async function diagnoseVector(config,signal,kind='embedding'){
  const key=normalizeVectorKey(config.vectorKey);
  const report=['摩羯座向量诊断','请求方式：Fetch / '+(kind==='models'?'GET':'POST'),
    '密钥：'+(key?'已填写（不会显示）':'未填写'),
    '密钥格式：'+(!key?'空':/[^\x21-\x7e]/.test(key)?'含空白或非 ASCII 字符，请核对复制':'可作为 Bearer 请求头'),
    'Authorization：'+(key?'将添加 Bearer 请求头（宿主实际转发需通过结果判断）':'未添加')];
  let ok=false;
  try{
    const url=vectorEndpoint(config.vectorUrl);
    // Host and safe standard route alone are useful for distinguishing China/global.
    report.push('接口域名：'+safeText(url.hostname,key));
    report.push('接口路径：'+(/\/v1\/embeddings\/?$/.test(url.pathname)?(kind==='models'?'/v1/models':'/v1/embeddings'):'自定义路径（不展示）'));
    report.push('模型：'+safeText(config.vectorModel,key));
    if(!key && /(^|\.)siliconflow\.(cn|com)$/i.test(url.hostname))throw Object.assign(Error(),{status:401});
    if(key&&/[^\x21-\x7e]/.test(key))throw TypeError('Invalid header');
    if(kind==='models'){
      if(!/\/embeddings\/?$/.test(url.pathname)||url.search)throw Error('unsupported route');
      url.pathname=url.pathname.replace(/\/embeddings\/?$/,'/models');
      const res=await fetch(url.href,{method:'GET',redirect:'error',headers:key?{Authorization:'Bearer '+key}:{},signal});
      await responseInfo(res,key,report);
      if(!res.ok)throw Object.assign(Error(),{status:res.status});
      const data=await res.json();
      if(!Array.isArray(data?.data))throw Error('invalid models response');
      report.push('模型列表：'+data.data.length+' 项；目标模型'+(data.data.some(x=>x?.id===String(config.vectorModel||'').trim())?'已列出':'未列出'));
    } else {
      const vectors=await embedBatch([testText],config,signal,undefined,(res,k)=>responseInfo(res,k,report));
      report.push('返回向量：'+vectors[0].length+' 维');
    }
    ok=true;report.push('结果：连接成功');
  }catch(e){
    report.push('结果：'+(signal?.aborted?'请求取消或超时':vectorFailure(e)));
    if(kind==='models'&&!report.some(x=>x.startsWith('HTTP 状态')))report.push('模型列表只支持无查询参数的标准 /embeddings 路径');
  }
  return {ok,report:report.join('\n')};
}
