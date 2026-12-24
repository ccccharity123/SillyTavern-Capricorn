import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {embedBatch,createMigration,normalizeVectorKey} from '../migration.js';
import {createVectorHealth,vectorFailure} from '../vector-health.js';
const cfg={vectorEnabled:true,vectorUrl:'https://example.invalid/v1/',vectorModel:' model ',vectorKey:' Bearer test-key\n'};
test('embedding transport normalizes pasted credential and OpenAI base URL',async()=>{
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async(url,options)=>{
   assert.equal(url,'https://example.invalid/v1/embeddings');
   assert.equal(options.headers.Authorization,'Bearer test-key');
   assert.deepEqual(JSON.parse(options.body),{model:'model',input:['test']});
   assert.equal(options.redirect,'error');
   return new Response(JSON.stringify({data:[{index:0,embedding:[1,2]}]}));
  };
  assert.equal(normalizeVectorKey(' bearer abc '),'abc');
  assert.deepEqual(await embedBatch(['test'],cfg),[[1,2]]);
 }finally{globalThis.fetch=original;}
});
test('401/403 pause remote requests until explicit reset or changed credentials',async()=>{
 let now=1000,calls=0,code=401;
 const health=createVectorHealth(async()=>{calls++;if(code)throw Object.assign(Error('private error text'),{status:code});return [[1,2]];},()=>now);
 await assert.rejects(health.request(['test'],cfg));
 assert.match(health.info(cfg),/HTTP 401/);
 assert.doesNotMatch(health.info(cfg),/private error text|test-key/);
 now+=1000000;
 assert.equal(health.ready(cfg),false);
 await assert.rejects(health.request(['test'],cfg));
 assert.equal(calls,1);
 const changed={...cfg,vectorKey:'new'};
 assert.equal(health.ready(changed),true);
 code=403;
 await assert.rejects(health.request(['test'],changed));
 assert.equal(health.ready(changed),false);
 health.reset();code=0;
 assert.equal(health.ready(changed),true);
 await health.request(['test'],changed);
 assert.equal(health.info(changed),'可用');
});
test('429 respects Retry-After and can recover automatically',async()=>{
 let now=0,failed=true;
 const health=createVectorHealth(async()=>{if(failed)throw Object.assign(Error(),{status:429,retryAfterMs:120000});return [[1]];},()=>now);
 await assert.rejects(health.request(['test'],cfg));
 now=119999;assert.equal(health.ready(cfg),false);
 now=120000;assert.equal(health.ready(cfg),true);
 failed=false;await health.request(['test'],cfg);
 assert.equal(health.info(cfg),'可用');
 assert.match(vectorFailure({status:404}),/模型配置错误/);
});
test('late failure cannot block health after explicit reset',async()=>{
 let reject;
 const health=createVectorHealth(()=>new Promise((_,r)=>{reject=r;}));
 const pending=health.request(['test'],cfg);
 health.reset();
 reject(Object.assign(Error(),{status:401}));
 await assert.rejects(pending);
 assert.equal(health.ready(cfg),true);
});
test('auth failure preserves persisted history vectors and resumes from checkpoint',async()=>{
 const rows=new Map([['one',[1,2]]]);let failed=true;
 const store={read:async()=>rows,write:async(_key,texts,vectors)=>{texts.forEach((t,i)=>rows.set(t,vectors[i]));return true;}};
 const migration=createMigration(store,async texts=>{if(failed)throw Object.assign(Error(),{status:401});return texts.map(()=>[1,2]);});
 const texts=['one','two'];
 await migration.step('scope',texts,cfg);
 assert.match(migration.info(),/构建暂停/);
 assert.deepEqual([...rows.keys()],['one']);
 failed=false;migration.resume();
 await migration.step('scope',texts,cfg);
 assert.equal(migration.state().done,2);
 assert.deepEqual([...rows.keys()],texts);
});
test('launcher protections are scoped to Capricorn and settings probe sends fixed text',()=>{
 const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
 const memory=readFileSync(new URL('../memory.js',import.meta.url),'utf8');
 assert.match(css,/button\.cap-island,[\s\S]*?content: normal !important/);
 assert.ok(css.includes('#shiyi-dock:not(.shiyi-collapsed) > button.shiyi-orb { display: none !important; }'));
 assert.match(memory,/diagnoseVector\(candidate,controller.signal,kind\)/);
 assert.match(readFileSync(new URL('../vector-diagnostic.js',import.meta.url),'utf8'),/Capricorn connection test/);
 assert.match(memory,/probeController\?\.abort\(\)/);
});
