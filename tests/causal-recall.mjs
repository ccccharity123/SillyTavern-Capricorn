import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {causalGraph,planCausalRecall,causalEvidenceActive} from '../causal-recall.js';
import {hybrid,buildDocs,cost} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
const categories=['事件','关系','成长','伏笔'];
const at=(floor,kind,patch,frame='当前')=>({floor,value:{叙事时态:frame,[kind]:[patch]}});
const base={
 a:at(1,'事件',{名称:'最初误会',状态:'已发生'}),
 b:at(5,'事件',{名称:'离开故乡',前因事件:['最初误会']}),
 c:at(10,'事件',{名称:'冬夜重逢',前因事件:['离开故乡']}),
 d:at(15,'关系',{名称:'两人关系',状态:'和好',前因事件:['冬夜重逢']}),
 e:at(20,'事件',{名称:'海边旅程',关联事件:['冬夜重逢']}),
 f:at(25,'事件',{名称:'海边失物',前因事件:['海边旅程']}),
};
const plan=(rows=base,query='两人关系怎么样',kinds=categories)=>planCausalRecall(buildTraces(rows),rows,kinds,query);
test('two-hop causal recall includes assertion-local relationship state and no inferred transitive edge',()=>{
 const evidence=plan();
 assert.equal(evidence.length,3);
 assert.match(evidence[0].line,/冬夜重逢 → 关系｜两人关系.*第 15 楼.*状态：和好/);
 assert.ok(evidence.some(e=>e.source==='c'));
 assert.ok(evidence.some(e=>e.source==='e'&&e.relation==='关联'));
 assert.ok(!evidence.some(e=>e.source==='b'||e.source==='f'));
 for(const item of evidence)assert.ok(causalEvidenceActive(causalGraph(buildTraces(base),base,categories),item,base));
});
test('relationship clear, flashback and reroll maintain correct link validity',()=>{
 const previous=plan()[0];
 const changed={...base,g:at(30,'关系',{名称:'两人关系',前因事件:[],状态:'陌生'}),h:at(31,'关系',{名称:'两人关系',前因事件:['冬夜重逢'],状态:'和好'},'回忆')};
 const acc=createTraceAccumulator();
 assert.deepEqual(acc.build(changed),buildTraces(changed));
 assert.deepEqual(plan(changed),[]);
 assert.ok(!causalEvidenceActive(causalGraph(buildTraces(changed),changed,categories),previous,changed));
 delete changed.g;
 assert.deepEqual(acc.update([['g',null]]),buildTraces(changed));
 assert.deepEqual(plan(changed),plan());
});
test('restricted, inactive, ambiguous, excluded and manual override endpoints cannot expand',()=>{
 const restricted={...base,r:at(30,'事件',{名称:'冬夜重逢',秘密:'不可公开'})};
 assert.deepEqual(plan(restricted),[]);
 assert.deepEqual(plan(base,'两人关系',['关系']),[]);
 assert.deepEqual(plan(base,'未命名事件'),[]);
 const entities=buildTraces(base);
 const duplicate={...entities.find(x=>x.title==='两人关系'),id:'other'};
 assert.deepEqual(planCausalRecall([...entities,duplicate],base,categories,'两人关系'),[]);
 assert.deepEqual(planCausalRecall(entities,{...base,d:undefined},categories,'两人关系'),[]);
 assert.deepEqual(planCausalRecall(entities.map(r=>r.title==='两人关系'?{...r,auto:false}:r),base,categories,'两人关系'),[]);
});
test('ordinary and sharded retrieval both offer causal evidence under the same strict budget',()=>{
 const entities=buildTraces(base);
 const rows=Object.fromEntries(Array.from({length:4100},(_,i)=>['k'+i,{sourceMessage:i,title:'剧情',content:'背景往事。'.repeat(35)}]));
 const options={mode:'smart',budget:2400,categories,causalRows:base,causalEntities:entities};
 const query='两人关系';
 const normal=hybrid(rows,entities,query,{...options,docs:buildDocs(rows,entities,options).filter(d=>d.kind==='entity'||d.recent)});
 const corpus=createDocumentCorpus(rows,entities,options);
 const docs=corpus.candidates(new Map(),{query},{});
 const sharded=hybrid(rows,entities,query,{...options,docs});
 for(const result of [normal,sharded]){
   assert.ok(result.causalCount>0);
   assert.match(result.content,/剧情因果证据/);
   assert.ok(result.causalEvidence.every(e=>base[e.source]));
   assert.ok(result.allocation.causal<=options.budget*.18);
   assert.ok(cost(result.content)<=options.budget);
 }
 assert.deepEqual(normal.causalEvidence,sharded.causalEvidence);
 for(const mode of ['archive','compact'])assert.equal(hybrid({},entities,query,{...options,mode}).causalCount,0);
 const tiny=hybrid({},entities,query,{...options,budget:100});
 assert.equal(tiny.causalCount,0);assert.ok(cost(tiny.content)<=100);
});
test('cyclic and high-fanout graph stays within edge cap and preserves input',()=>{
 const rows={a:at(1,'事件',{名称:'循环开端',前因事件:['循环终点']}),b:at(2,'事件',{名称:'循环终点',前因事件:['循环开端']})};
 for(let i=0;i<300;i++)rows['k'+i]=at(i+3,'事件',{名称:'支线事件'+i,前因事件:['循环开端']});
 const entities=buildTraces(rows),before=JSON.stringify(entities);
 const out=planCausalRecall(entities,rows,categories,'循环开端');
 assert.ok(out.length>0&&out.length<=8);
 assert.equal(new Set(out.map(e=>e.id)).size,out.length);
 assert.equal(JSON.stringify(entities),before);
});
