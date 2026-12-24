import test from 'node:test';
import assert from 'node:assert/strict';
import {createVectorCredentials} from '../vector-credentials.js';
import {diagnoseVector} from '../vector-diagnostic.js';
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
const cn='https://api.siliconflow.cn/v1',com='https://api.siliconflow.com/v1/embeddings';
test('opt-in local key survives a new session but stays isolated by exact endpoint',()=>{
 const localStorage=storage(),sessionStorage=storage();
 const first=createVectorCredentials({localStorage,sessionStorage});
 first.save(cn,' Bearer sk-example ',true);
 const restarted=createVectorCredentials({localStorage,sessionStorage:storage()});
 assert.deepEqual(restarted.get(cn+'/embeddings'),{key:'sk-example',remember:true,source:'local'});
 assert.equal(restarted.get(com).key,'');
 restarted.save(com,'com-secret',false);
 assert.equal(restarted.get(cn).key,'sk-example');
 assert.equal(createVectorCredentials({localStorage,sessionStorage:storage()}).get(com).key,'');
});
test('unchecking remember or clearing the password removes persistent value',()=>{
 const host={localStorage:storage(),sessionStorage:storage()};
 const c=createVectorCredentials(host);
 c.save(cn,'abc',true);c.save(cn,'abc',false);
 assert.equal(createVectorCredentials({localStorage:host.localStorage,sessionStorage:storage()}).get(cn).key,'');
 assert.equal(createVectorCredentials(host).get(cn).key,'abc');
 c.save(cn,'',false);
 assert.equal(createVectorCredentials(host).get(cn).key,'');
});
test('legacy key is never automatically attached to an endpoint; storage failure is explicit',()=>{
 const sessionStorage=storage();sessionStorage.setItem('capricorn-vector-key','old-secret');
 const c=createVectorCredentials({sessionStorage,get localStorage(){throw Error('blocked')}});
 assert.equal(c.legacy(),'old-secret');
 assert.equal(c.get(cn).key,'');
 assert.throws(()=>c.save(cn,'new-secret',true),/无法记住密钥/);
 assert.equal(c.save(cn,'new-secret',false).key,'new-secret');
 c.clearLegacy();assert.equal(c.legacy(),'');
});
test('diagnostic displays structured 401 details but redacts full key and uses fixed text',async()=>{
 const original=globalThis.fetch,key='sk-test-secret-123456789';
 try{
  globalThis.fetch=async(url,opts)=>{
   assert.equal(url,cn+'/embeddings');assert.equal(opts.headers.Authorization,'Bearer '+key);
   assert.deepEqual(JSON.parse(opts.body).input,['Capricorn connection test']);
   assert.equal(opts.redirect,'error');
   return Response.json({error:{code:'invalid_api_key',message:'Bad key '+key}},{status:401});
  };
  const result=await diagnoseVector({vectorUrl:cn,vectorModel:'BAAI/bge-m3',vectorKey:key},undefined);
  assert.equal(result.ok,false);assert.match(result.report,/HTTP 状态：401/);
  assert.match(result.report,/invalid_api_key/);assert.match(result.report,/Bad key/);
  assert.ok(!result.report.includes(key));
 }finally{globalThis.fetch=original;}
});
test('model-list diagnosis uses the same endpoint and reports target availability without sending story text',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async(url,opts)=>{
   assert.equal(url,com.replace('embeddings','models'));assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);
   return Response.json({data:[{id:'BAAI/bge-m3'}]});
  };
  const result=await diagnoseVector({vectorUrl:com,vectorModel:'BAAI/bge-m3',vectorKey:'test-key'},undefined,'models');
  assert.ok(result.ok);assert.match(result.report,/目标模型已列出/);
 }finally{globalThis.fetch=original;}
});
test('HTML proxy responses and hidden characters are not echoed or sent',async()=>{
 const original=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async()=>{calls++;return new Response('<html>private proxy response</html>',{status:401,headers:{'content-type':'text/html'}});};
  const cfg={vectorUrl:cn,vectorModel:'BAAI/bge-m3',vectorKey:'test-key'};
  const proxy=await diagnoseVector(cfg);
  assert.match(proxy.report,/text\/html/);assert.doesNotMatch(proxy.report,/private proxy response/);
  const hidden=await diagnoseVector({...cfg,vectorKey:'abc\u200bdef'});
  assert.match(hidden.report,/非 ASCII/);assert.equal(calls,1);
 }finally{globalThis.fetch=original;}
});
