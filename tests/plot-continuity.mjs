import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {planCausalContinuity,causalGraph,causalEvidenceActive} from '../causal-recall.js';
import {planAgendaRecall,agendaEvidenceActive} from '../agenda-recall.js';
import {buildCastNetwork} from '../cast-network.js';
import {hybrid,buildDocs,cost} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
const categories=['人物','事件','关系','成长','伏笔'];
const at=(floor,kind,patch,frame='当前',time)=>({floor,value:{叙事时态:frame,...(time?{时间:time}:{}),[kind]:[patch]}});
const chain={
 a:at(1,'事件',{名称:'旧日误会'}),
 b:at(100,'事件',{名称:'远走',前因事件:['旧日误会']}),
 c:at(500,'事件',{名称:'归乡',前因事件:['远走']}),
 d:at(1000,'事件',{名称:'重逢',前因事件:['归乡']}),
 e:at(2000,'关系',{名称:'关系和好',状态:'和好',前因事件:['重逢']}),
 f:at(2010,'事件',{名称:'异地支线',关联事件:['归乡']}),
};
const plan=(rows=chain,query='旧日误会和关系和好')=>planCausalContinuity(buildTraces(rows),rows,categories,query);
test('explicit four-hop path spans distant floors without inventing a direct edge',()=>{
 const path=plan().path;
 assert.equal(path.kind,'directed');assert.deepEqual(path.edges.map(e=>e.source),['b','c','d','e']);
 assert.ok(path.edges.every(e=>e.relation==='因果'));
 assert.ok(path.edges.every(e=>causalEvidenceActive(causalGraph(buildTraces(chain),chain,categories),e,chain)));
 assert.equal(plan(chain,'关系和好和旧日误会').path.fromId,path.fromId);
 assert.equal(plan(chain,'旧日误会和异地支线').path,null);
});
test('current edge removal or private endpoint breaks path; flashback cannot relink',()=>{
 const rows={...chain,g:at(2020,'事件',{名称:'归乡',前因事件:[]}),h:at(2030,'事件',{名称:'归乡',前因事件:['远走']},'回忆')};
 assert.equal(plan(rows).path,null);
 const acc=createTraceAccumulator();acc.build(rows);delete rows.g;
 assert.deepEqual(acc.update([['g',null]]),buildTraces(rows));
 assert.equal(plan(rows).path.edges.length,4);
 assert.equal(plan({...chain,g:at(2020,'事件',{名称:'归乡',秘密:'私人'})}).path,null);
});
test('two directed paths are flagged for review, associations never create a route',()=>{
 const rows={a:at(1,'事件',{名称:'循环开端',前因事件:['循环终点']}),b:at(2,'事件',{名称:'循环终点',前因事件:['循环开端']})};
 const path=plan(rows,'循环开端与循环终点').path;
 assert.equal(path.kind,'bidirectional');assert.equal(path.edges.length,2);
 const output=hybrid({},buildTraces(rows),'循环开端与循环终点',{mode:'smart',budget:3000,categories,causalRows:rows,causalEntities:buildTraces(rows)});
 assert.match(output.content,/存在循环可能，待核对/);
 assert.equal(output.causalPath.kind,'bidirectional');
 assert.ok(cost(output.content)<=3000);
});
test('ambiguous longest title blocks shorter overlapping endpoint; path is bounded to four edges',()=>{
 const rows={...chain,g:at(3000,'事件',{名称:'尾声',前因事件:['重逢']})};
 const entities=buildTraces(rows);
 const duplicate={...entities.find(r=>r.title==='关系和好'),id:'duplicate'};
 assert.equal(planCausalContinuity([...entities,duplicate],rows,categories,'旧日误会与关系和好').path,null);
 assert.equal(plan({...chain,g:at(3000,'事件',{名称:'最终别离',前因事件:['重逢']}),h:at(4000,'成长',{名称:'成长完成',前因事件:['最终别离']})},'旧日误会和成长完成').path,null);
});
test('causal path is injected atomically under budget and both retrieval paths agree',()=>{
 const entities=buildTraces(chain),query='旧日误会和关系和好';
 const rows=Object.fromEntries(Array.from({length:4100},(_,i)=>['k'+i,{sourceMessage:i,title:'摘要',content:'背景故事'}]));
 const opt={mode:'smart',budget:3200,categories,causalRows:chain,causalEntities:entities};
 const normal=hybrid(rows,entities,query,{...opt,docs:buildDocs(rows,entities,opt).filter(d=>d.kind==='entity'||d.recent)});
 const corpus=createDocumentCorpus(rows,entities,opt);
 const shard=hybrid(rows,entities,query,{...opt,docs:corpus.candidates(new Map(),{query},{})});
 for(const r of [normal,shard]){
   assert.equal(r.causalPath.edgeIds.length,4);assert.ok(r.causalPath.edgeIds.every(id=>r.causalEvidence.some(e=>e.id===id)));
   assert.ok(r.allocation.causal<=opt.budget*.30);assert.ok(r.estimate<=opt.budget);
 }
 const tiny=hybrid({},entities,query,{...opt,budget:250});
 assert.equal(tiny.causalPath,null);assert.ok(tiny.estimate<=250);
});
const agendaRows={
 a:at(3,'人物',{姓名:'白禾'}),
 b:at(4,'人物',{姓名:'林澄'}),
 c:at(10,'伏笔',{名称:'归还钥匙',类型:'约定',状态:'待兑现',人物:['白禾'],约定:'归还原件',期限:'1900年1月5日'},'当前','1900年1月1日'),
 d:at(20,'伏笔',{名称:'归还钥匙',状态:'暂停'}),
 e:at(30,'伏笔',{名称:'归还钥匙',状态:'待兑现'}),
 f:at(40,'伏笔',{名称:'旧日远行',类型:'约定',状态:'已兑现',人物:['林澄']}),
 g:at(50,'伏笔',{名称:'寻找工作',类型:'阶段目标',状态:'进行中',目标:'建立独立生活'}),
 h:at(60,'事件',{名称:'新的一天'},'当前','1900年1月6日'),
 i:at(70,'伏笔',{名称:'归还钥匙',状态:'已兑现'},'回忆','1900年1月2日'),
};
const agenda=(rows=agendaRows,query='未兑现约定')=>{
 const entities=buildTraces(rows);
 return planAgendaRecall(entities,rows,categories,query,{castNetwork:buildCastNetwork(entities,rows)});
};
test('agenda tracks current cycle, current fictional deadline and source keys, ignoring flashback',()=>{
 const items=agenda();
 assert.equal(items.length,1);assert.equal(items[0].status,'active');
 assert.match(items[0].line,/第 30 楼.*第 10 楼.*归还原件.*期限已过.*第 60 楼/);
 assert.deepEqual(new Set(items[0].sources),new Set(['c','e','h']));
 assert.ok(agendaEvidenceActive(buildTraces(agendaRows),agendaRows,categories,items[0]));
});
test('fulfilled and reopened promises reflect current source; expiry never closes the item',()=>{
 const closed={...agendaRows,j:at(80,'伏笔',{名称:'归还钥匙',状态:'已兑现'})};
 assert.deepEqual(agenda(closed),[]);
 const explicit=agenda(closed,'归还钥匙');
 assert.equal(explicit[0].status,'resolved');assert.match(explicit[0].line,/不作为待完成事项/);
 const reopened={...closed,k:at(90,'伏笔',{名称:'归还钥匙',状态:'待兑现'})};
 const item=agenda(reopened)[0];
 assert.equal(item.floor,90);assert.doesNotMatch(item.line,/起于第 10 楼/);
 assert.ok(!agendaEvidenceActive(buildTraces(reopened),reopened,categories,explicit[0]));
});
test('agenda request scoped to uniquely named current participant, no alias or unrelated pending flood',()=>{
 assert.equal(agenda(agendaRows,'林澄还有未兑现约定吗').length,0);
 assert.match(agenda(agendaRows,'白禾还有未兑现约定吗')[0].line,/归还钥匙/);
 assert.equal(agenda(agendaRows,'今天天气如何').length,0);
 assert.match(agenda(agendaRows,'未完成的阶段目标')[0].line,/寻找工作/);
});
test('restricted/manual, ambiguous titles and same-floor contradictory status fail closed',()=>{
 const restricted={...agendaRows,j:at(80,'伏笔',{名称:'归还钥匙',秘密:'隐私'})};
 assert.deepEqual(agenda(restricted),[]);
 const conflict={...agendaRows,j:{floor:80,value:{伏笔:[{名称:'归还钥匙',状态:'已兑现'},{名称:'归还钥匙',状态:'待兑现'}]}}};
 assert.deepEqual(agenda(conflict),[]);
 const entities=buildTraces(agendaRows),row=entities.find(r=>r.title==='归还钥匙');
 assert.deepEqual(planAgendaRecall([...entities,{...row,id:'other'}],agendaRows,categories,'归还钥匙'),[]);
 assert.deepEqual(planAgendaRecall([{...row,auto:false}],agendaRows,categories,'归还钥匙'),[]);
});
test('agenda does not infer dates or states from device time or ambiguous date text',()=>{
 const rows={...agendaRows,h:at(60,'事件',{名称:'新的一天'},'当前','1900年1月6日或以后')};
 assert.doesNotMatch(agenda(rows)[0].line,/期限已过/);
 assert.equal(agenda(rows)[0].status,'active');
});
test('agenda evidence is bounded, source-linked and fits both recall paths',()=>{
 const entities=buildTraces(agendaRows),query='白禾未兑现约定',opt={mode:'smart',budget:3200,categories,causalEntities:entities,causalRows:agendaRows,castNetwork:buildCastNetwork(entities,agendaRows)};
 const normal=hybrid({},entities,query,opt);
 const corpus=createDocumentCorpus({},entities,opt);
 const sharded=hybrid({},entities,query,{...opt,docs:corpus.candidates(new Map(),{query},{})});
 for(const r of [normal,sharded]){
   assert.equal(r.agendaCount,1);assert.match(r.content,/剧情事项核对/);assert.ok(r.estimate<=opt.budget);
   assert.ok(r.allocation.agenda<=opt.budget*.18);assert.ok(r.agendaEvidence[0].sources.every(key=>agendaRows[key]));
 }
 assert.deepEqual(normal.agendaEvidence,sharded.agendaEvidence);
 assert.equal(hybrid({},entities,query,{...opt,mode:'compact'}).agendaCount,0);
});

test('explicit direct endpoint survives hundreds of newer fanout edges',()=>{
 const rows={a:at(1,'事件',{名称:'古老起因'}),b:at(2,'事件',{名称:'最早后果',前因事件:['古老起因']})};
 for(let i=0;i<2000;i++)rows['extra'+i]=at(i+3,'事件',{名称:'支线事件'+i,前因事件:['古老起因']});
 const output=plan(rows,'古老起因与最早后果');
 assert.equal(output.path.edges.length,1);assert.equal(output.path.edges[0].source,'b');
 assert.ok(output.local.length<=8);
});
test('large pending agenda selects at most three items and keeps state unchanged',()=>{
 const rows={};
 for(let i=0;i<1000;i++)rows['k'+i]=at(i,'伏笔',{名称:'远期约定'+i,类型:'约定',状态:'待兑现'});
 const entities=buildTraces(rows),before=JSON.stringify(entities);
 const result=planAgendaRecall(entities,rows,categories,'未兑现约定');
 assert.equal(result.length,3);assert.ok(result.every(item=>item.status==='active'));
 assert.equal(JSON.stringify(entities),before);
});
