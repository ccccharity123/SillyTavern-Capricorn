import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator,buildKnowledge} from '../traces.js';
import {threadStatus} from '../thread-status.js';
import {entityProjection,hybrid,transitionHistory} from '../hybrid.js';
import {selectForeshadow} from '../foreshadow.js';
const row=(floor,kind,patch,frame='当前')=>({floor,value:{叙事时态:frame,[kind]:[patch]}});
const thread=(floor,status,frame='当前')=>row(floor,'伏笔',{名称:'冬日之约',状态:status,原因:'亲口承诺'},frame);
test('statuses classify precisely without altering author wording',()=>{
 assert.equal(threadStatus('待兑现'),'active');
 assert.equal(threadStatus('已兑现'),'resolved');
 assert.equal(threadStatus('已错过'),'closed');
 assert.equal(threadStatus('暂停'),'paused');
 assert.equal(threadStatus('尚不确定是否已解决'),'unknown');
});
test('fulfilled promise stays fulfilled even in a flashback; deleting its resolution reopens it',()=>{
 const rows={'1:aaa':thread(1,'待兑现'),'8:bbb':thread(8,'已兑现'),'10:ccc':thread(10,'待兑现','回忆')};
 const acc=createTraceAccumulator();
 let entities=acc.build(rows);
 assert.deepEqual(entities,buildTraces(rows));
 assert.equal(entities[0].status,'已兑现');
 assert.equal(entities[0].stateTimeline.length,3);
 assert.equal(entities[0].stateTimeline[2].current,false);
 assert.equal(entityProjection(entities[0],2).mainline,false);
 delete rows['8:bbb'];
 entities=acc.update([['8:bbb',null]]);
 assert.deepEqual(entities,buildTraces(rows));
 assert.equal(entities[0].status,'待兑现');
 assert.equal(entityProjection(entities[0],2).mainline,true);
});
test('pause and closure suppress prior active duplicates and old echo',()=>{
 const a=entityProjection({id:'a',kind:'伏笔',title:'冬日之约',fields:{状态:'待兑现'},stateFloor:1},2);
 for(const status of ['暂停','已错过','已失效','已兑现','未确认']){
 const b=entityProjection({id:'b',kind:'伏笔',title:'冬日之约',fields:{状态:status},stateFloor:2},2);
 assert.equal(selectForeshadow([a,b],{query:'冬日之约',echo:{[a.id]:3},allowFallback:true}).size,0,status);
 const result=hybrid({},[],'别的事情',{docs:[b],scores:[0],echo:{[b.id]:2},mode:'smart',budget:1000});
 assert.equal(result.threadCount,0);
 assert.equal(result.content,'');
 }
});
test('growth and event timeline preserve causal fields and current state, and replay after edit',()=>{
 const rows={a:row(1,'成长',{名称:'独立生活',阶段:'开始',原因:'离家',目标:'独立'}),b:row(2,'成长',{名称:'独立生活',阶段:'完成',结果:'能独立生活'}),c:row(3,'成长',{名称:'独立生活',阶段:'开始'},'过去'),d:row(4,'事件',{名称:'离职',原因:'合同到期',后果:['搬家','寻找工作']})};
 const acc=createTraceAccumulator();
 let entities=acc.build(rows);
 let growth=entities.find(x=>x.kind==='成长');
 assert.equal(growth.fields.阶段,'完成');
 assert.match(transitionHistory(growth,3).join(' '),/过去.*开始/);
 assert.match(transitionHistory(growth,3).join(' '),/原因：离家/);
 assert.deepEqual(entities.find(x=>x.kind==='事件').stateTimeline[0].changes.后果,['搬家','寻找工作']);
 rows.b=row(2,'成长',{名称:'独立生活',阶段:'进行中'});
 entities=acc.update([['b',rows.b]]);
 assert.deepEqual(entities,buildTraces(rows));
 assert.equal(entities.find(x=>x.kind==='成长').fields.阶段,'进行中');
});
test('restricted facts cannot appear in public progress history',()=>{
 const rows={a:thread(1,'待兑现'),b:row(2,'伏笔',{名称:'冬日之约',状态:'已兑现',秘密:'私人信息'})};
 assert.deepEqual(buildTraces(rows),[]);
 const knowledge=buildKnowledge({a:row(1,'认知',{名称:'秘密',客观事实:'事实',公开:false,知情者:['甲']})});
 assert.equal(knowledge[0].public,false);
});
