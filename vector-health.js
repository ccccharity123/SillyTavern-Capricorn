// Session-only health, shared by foreground and migration. Never persist credentials.
import { normalizeVectorKey } from './migration.js?v=4.8.10';

export function vectorFailure(error) {
  const code = Number(error?.status) || 0;
  if (code === 401) return '认证失败（HTTP 401）：请检查 API Key 或重新填写后保存';
  if (code === 403) return '认证失败（HTTP 403）：请检查密钥权限和模型访问权限';
  if (code === 402) return '额度不足（HTTP 402）：请检查服务额度';
  if (code === 429) return '限流或额度不足（HTTP 429）：稍后自动重试';
  if (code === 400 || code === 404 || code === 422) return '接口或模型配置错误（HTTP '+code+'）：请核对完整地址和模型';
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return '请求超时或取消，请重试';
  if (error?.name === 'TypeError') return '网络请求失败：请检查网络、跨域限制及接口地址';
  return code ? '请求失败（HTTP '+code+'）' : '请求失败：请检查接口地址和向量响应格式';
}
export function vectorNeedsCorrection(error) {
  return [400,401,402,403,404,422].includes(Number(error?.status));
}
export function createVectorHealth(embed, clock = Date.now) {
  let identity, state = '待验证', retryAt = 0, failures = 0, blocked = false, epoch = 0;
  function reset() { state='待验证'; retryAt=failures=0; blocked=false; epoch++; }
  function sync(cfg) {
    const key = JSON.stringify([cfg.vectorUrl,cfg.vectorModel,normalizeVectorKey(cfg.vectorKey)]);
    if (key !== identity) { identity=key; reset(); }
    return key;
  }
  function info(cfg) {
    if (!cfg.vectorEnabled || !cfg.vectorUrl || !cfg.vectorModel) return '未配置';
    sync(cfg);
    return retryAt && clock() >= retryAt ? '等待恢复验证' : state;
  }
  async function request(texts,cfg,signal,onRequest) {
    const key=sync(cfg), currentEpoch=epoch;
    if(blocked || clock()<retryAt) { const e=Error('向量服务暂停'); e.retryAfterMs=Math.max(0,retryAt-clock()); throw e; }
    try {
      const result=await embed(texts,cfg,signal,onRequest);
      if(identity===key&&epoch===currentEpoch&&!signal?.aborted){state='可用';retryAt=failures=0;}
      return result;
    } catch(e) {
      if(identity===key&&epoch===currentEpoch&&!signal?.aborted){
        blocked=vectorNeedsCorrection(e);
        state=vectorFailure(e);
        if(blocked) state+=' · 已暂停远程请求';
        else retryAt=clock()+Math.max(e.retryAfterMs||0,Math.min(900000,60000*2**Math.min(failures++,4)));
      }
      throw e;
    }
  }
  return {request,info,reset,ready:cfg=>{sync(cfg);return !blocked&&clock()>=retryAt;}};
}
