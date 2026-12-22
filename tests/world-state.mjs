import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {eventPhase,eventMayBeCausal} from '../event-phase.js';
import {indexPlotLinks} from '../plot-links.js';
import {planCausalRecall} from '../causal-recall.js';
import {buildCastNetwork} from '../cast-network.js';
import {createImportanceIndex} from '../memory-priority.js';
import {planWorldState,worldEvidenceActive} from '../world-state.js';
import {auditContinuity,auditReferenceGaps} from '../continuity.js';
import {hybrid,entityProjection,cost,createEntityDocCache} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
import {tiers,isBuiltInContent,mergePreset} from '../preset.js';
const at=(floor,kind,patch,time='',frame='当前')=>({floor,value:{叙事时态:frame,时间:time,[kind]:[patch]}});
const event=(floor,patch,time='',frame='当前')=>at(floor,'事件',{名称:'海边旅行',...patch},time,frame);
const categories=['事件','人物','关系','物品'];
const plan=event(2,{事件阶段:'计划中',人物:['林澄'],前因事件:['离开故乡'],结果:'计划登岛'});
const base={a:at(1,'事件',{名称:'离开故乡',事件阶段:'已发生'}),p:at(1,'人物',{姓名:'林澄',所在地:'车站'}),b:plan};
const find=(rows,title='海边旅行')=>buildTraces(rows).find(r=>r.title===title);
test('planned event retained as a record, excluded from causal and participation graphs and outcome priority',()=>{
 const entities=buildTraces(base),row=find(base);
 assert.equal(eventPhase(row),'planned');
 assert.equal(eventMayBeCausal(row),false);
 assert.match(entityProjection(row,2).currentLine,/计划中（未确认发生）/);
 assert.equal(indexPlotLinks(entities).has(row.id),false);
 assert.equal(planCausalRecall(entities,base,categories,'海边旅行').length,0);
 assert.equal(buildCastNetwork(entities,base).links.has(row.id),false);
 assert.equal(createImportanceIndex({b:{sourceMessage:2}},entities,base,categories).get('b'),undefined);
 assert.match(planWorldState(entities,base,categories,'海边旅行')[0].line,/未确认发生/);
});
test('phase transitions do not promote planned outcome, participant or causal field into an actual event; reroll restores',()=>{
 const c=event(3,{事件阶段:'已发生',内容:'到达海岸'});
 const rows={...base,c},acc=createTraceAccumulator();
 let entities=acc.build(rows),row=entities.find(r=>r.title==='海边旅行');
 assert.deepEqual(entities,buildTraces(rows));
 assert.equal(eventPhase(row),'occurred');
 assert.equal(row.fields.前因事件,undefined);
 assert.equal(row.fields.人物,undefined);
 assert.equal(row.fields.结果,undefined);
 assert.match(row.history.join('\n'),/计划中.*计划登岛/);
 assert.match(entityProjection(row,5).line,/历史变化（非当前状态）.*计划中/);
 assert.equal(planCausalRecall(entities,rows,categories,'海边旅行').length,0);
 delete rows.c;entities=acc.update([['c',null]]);
 assert.deepEqual(entities,buildTraces(rows));assert.equal(eventPhase(entities.find(r=>r.title==='海边旅行')),'planned');
});
test('explicit actual causal evidence works after promotion; current phase has versioned provenance',()=>{
 const rows={...base,c:event(3,{事件阶段:'已发生',人物:['林澄'],前因事件:['离开故乡'],结果:'抵达海岸'})};
 const entities=buildTraces(rows),row=find(rows);
 assert.equal(planCausalRecall(entities,rows,categories,'海边旅行').length,1);
 assert.equal(buildCastNetwork(entities,rows).links.has(row.id),true);
 const item=planWorldState(entities,rows,categories,'海边旅行')[0];
 assert.deepEqual(item.sources,['c']);assert.equal(worldEvidenceActive(entities,rows,categories,item),true);
 assert.equal(worldEvidenceActive(buildTraces(base),base,categories,item),false);
 assert.equal(worldEvidenceActive(entities,{...rows,c:undefined},categories,item),false);
});
test('phase is not advanced by flashbacks, future frames, dates, generic patches or unclear status',()=>{
 const rows={...base,c:event(3,{事件阶段:'已发生'},'2026-12-22 12:00','回忆'),d:event(4,{事件阶段:'已发生'},'','未来'),e:event(5,{内容:'预定日期已至'},'2027-01-01')};
 assert.equal(eventPhase(find(rows)),'planned');
 assert.equal(eventPhase(find({...rows,f:event(6,{事件阶段:'不详'})})),'uncertain');
 assert.equal(eventPhase(find({...rows,g:event(7,{事件阶段:'已发生',状态:'已取消'})})),'uncertain');
});
test('same-moment conflicting phase fails closed; later explicit distinct moment resolves',()=>{
 const rows={...base,c:event(3,{事件阶段:'计划中'},'2026-01-01 10:00'),d:event(4,{事件阶段:'已发生',前因事件:['离开故乡']},'2026年1月1日 10:00')};
 const entities=buildTraces(rows),row=find(rows);
 assert.equal(eventPhase(row),'uncertain');
 assert.ok(auditContinuity(entities,rows).issues.some(x=>x.field==='事件阶段'));
 assert.equal(planWorldState(entities,rows,categories,'海边旅行').length,0);
 assert.equal(planCausalRecall(entities,rows,categories,'海边旅行').length,0);
 const later={...rows,e:event(5,{事件阶段:'已发生',前因事件:['离开故乡']},'2026-01-01 11:00')};
 assert.equal(eventPhase(find(later)),'occurred');
 assert.match(planWorldState(buildTraces(later),later,categories,'海边旅行')[0].line,/已发生/);
});
test('planned target does not count as valid causal link; actual later target restores link',()=>{
 const rows={...base,z:at(4,'事件',{名称:'归来',前因事件:['海边旅行']})};
 assert.equal(planCausalRecall(buildTraces(rows),rows,categories,'归来').length,0);
 assert.ok(auditReferenceGaps(buildTraces(rows),rows).some(x=>x.first.value==='海边旅行'));
 const updated={...rows,c:event(3,{事件阶段:'已发生'})};
 assert.equal(planCausalRecall(buildTraces(updated),updated,categories,'归来').length,1);
});
test('current person/relationship/item state sourced per field; old values and same-time disagreements not repeated as current facts',()=>{
 const rows={a:at(1,'人物',{姓名:'林澄',所在地:'车站',身份:'学生',存活状态:'存活'}),
 b:at(2,'人物',{姓名:'林澄',所在地:'港口',状态:'未知'}),
 c:at(3,'物品',{名称:'旧怀表',持有者:'甲'},'2026-01-01 10:00'),
 d:at(4,'物品',{名称:'旧怀表',持有者:'乙',归属:'家族'},'2026-01-01 10:00'),
 e:at(5,'关系',{名称:'两人关系',状态:'朋友'}),
 f:at(6,'人物',{姓名:'林澄',所在地:'家中'},'','回忆')};
 const entities=buildTraces(rows),items=planWorldState(entities,rows,categories,'林澄、旧怀表和两人关系');
 assert.equal(items.length,3);
 const person=items.find(x=>x.line.includes('林澄')),object=items.find(x=>x.line.includes('旧怀表'));
 assert.match(person.line,/港口/);assert.doesNotMatch(person.line,/车站|家中|未知/);
 assert.deepEqual(new Set(person.sources),new Set(['a','b']));
 assert.match(object.line,/家族/);assert.doesNotMatch(object.line,/持有者/);
 assert.equal(worldEvidenceActive(entities,rows,categories,person),true);
 const changed={...rows,g:at(7,'人物',{姓名:'林澄',所在地:'家中'})};
 assert.equal(worldEvidenceActive(buildTraces(changed),changed,categories,person),false);
});
test('private, ambiguous, stale and excluded entities cannot provide verified world-state evidence',()=>{
 const rows={...base,s:at(6,'人物',{姓名:'林澄',公开:false,所在地:'密室'})};
 assert.equal(planWorldState(buildTraces(rows),rows,categories,'林澄').length,0);
 const entity=find(base,'林澄'),entities=buildTraces(base);
 assert.equal(planWorldState([...entities,{...entity,id:'another'}],base,categories,'林澄').length,0);
 assert.equal(planWorldState(entities,base,['物品'],'林澄').length,0);
 assert.equal(planWorldState(entities,{...base,p:undefined},categories,'林澄').length,0);
 assert.equal(planWorldState(entities,base,categories,'其他人').length,0);
});
test('world-state integration uses same phase in both document paths and respects atomic budgets and archive mode',()=>{
 const entities=buildTraces(base),options={mode:'smart',categories,causalRows:base,causalEntities:entities,budget:2500};
 const result=hybrid({},entities,'海边旅行',options);
 assert.equal(result.worldCount,1);assert.match(result.content,/当前世界状态/);assert.match(result.content,/未确认发生/);
 assert.ok(result.allocation.world<=options.budget*.18);assert.ok(cost(result.content)<=options.budget);
 assert.equal(hybrid({},entities,'海边旅行',{...options,budget:80}).worldCount,0);
 assert.equal(hybrid({},entities,'海边旅行',{...options,mode:'archive'}).worldCount,0);
 const corpus=createDocumentCorpus({},entities,options),cache=createEntityDocCache(),row=find(base);
 assert.equal(corpus.resolve('e:'+row.id).currentLine,cache.get(row,2).currentLine);
});
test('same-floor phase conflict, later re-roll and 1500-event incremental replay',()=>{
 const rows={...base};
 for(let i=5;i<1505;i++)rows['k'+i]=at(i,'事件',{名称:'计划'+i,事件阶段:'计划中'});
 const acc=createTraceAccumulator();acc.build(rows);
 rows.x={floor:1506,value:{事件:[{名称:'海边旅行',事件阶段:'已发生'},{名称:'海边旅行',事件阶段:'计划中'}]}};
 let incremental=acc.update([['x',rows.x]]);
 assert.deepEqual(incremental,buildTraces(rows));assert.equal(eventPhase(incremental.find(r=>r.title==='海边旅行')),'uncertain');
 delete rows.x;incremental=acc.update([['x',null]]);assert.deepEqual(incremental,buildTraces(rows));
});
test('optional preset guidance recognizes previous built-in version but does not auto-modify custom entries',()=>{
 const table=tiers.find(group=>group[0].tag==='table');
 assert.equal(table.length,3);
 for(const tier of table){
   assert.match(tier.content,/事件阶段/);
   const previous=tier.content.slice(0,tier.content.lastIndexOf('\n'));
   assert.equal(isBuiltInContent(tier,previous),true);
   assert.equal(isBuiltInContent(tier,previous+'自定义'),false);
 }
 const original={prompts:[{identifier:'custom',content:'用户自定义'}],prompt_order:[{identifier:'custom',enabled:true}]};
 const output=mergePreset(original,[table[0]]);
 assert.equal(output.prompts[0].content,'用户自定义');assert.equal(original.prompts.length,1);
});
