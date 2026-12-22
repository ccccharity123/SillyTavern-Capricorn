import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {plotType,openAgenda} from '../plot-links.js';
import {planPlotStage,plotStageEvidenceActive,plotStageOverview} from '../plot-stage.js';
import {auditContinuity} from '../continuity.js';
import {hybrid,cost} from '../hybrid.js';
import {tiers,isBuiltInContent} from '../preset.js';
const at=(floor,kind,patch,time='',frame='当前')=>({floor,value:{叙事时态:frame,时间:time,[kind]:[patch]}});
const task=(floor,patch,time='',frame='当前')=>at(floor,'伏笔',patch,time,frame);
const categories=['伏笔','人物','事件'];
const base={
 a:task(1,{名称:'归乡之路',类型:'主线',状态:'进行中',阶段:'启程',目标:'找到真相',阶段进展:'登车'}),
 b:task(2,{名称:'旧友支线',类型:'支线',状态:'进行中',所属线路:'归乡之路',阶段:'重逢'}),
 c:at(3,'人物',{姓名:'林澄'}),
 d:at(4,'人物',{姓名:'陈晴'}),
 e:task(5,{名称:'林澄的独立计划',类型:'NPC目标',状态:'进行中',目标人物:'林澄',所属线路:'旧友支线',目标:'开书店',最近行动:'寻找店铺'}),
 f:task(6,{名称:'陈晴的独立计划',类型:'NPC目标',状态:'进行中',目标人物:'陈晴',目标:'远行'}),
};
const query=(rows=base,q='当前主线',cats=categories)=>planPlotStage(buildTraces(rows),rows,cats,q);
const find=(rows,title)=>buildTraces(rows).find(x=>x.title===title);
test('main and side lines are separate; explicit close does not close children or end story',()=>{
 const rows={...base,g:task(8,{名称:'归乡之路',状态:'已结束'})};
 assert.equal(plotType(find(rows,'归乡之路')),'主线');
 assert.equal(query(rows,'当前主线').length,0);
 assert.match(query(rows,'已结束线路')[0].line,/不代表整个故事结束/);
 const child=query(rows,'旧友支线')[0];
 assert.match(child.line,/进行中.*归乡之路.*已结束.*子事项状态独立/);
 assert.deepEqual(child.sources,['b','a','g']);
 assert.ok(openAgenda(buildTraces(rows)).some(x=>x.title==='旧友支线'));
});
test('NPC goals require explicit owner, no participant or alias inference; exact query isolates other goals',()=>{
 const rows={...base,g:task(7,{名称:'未明确归属',类型:'NPC目标',状态:'进行中',人物:['林澄'],目标:'旅行'})};
 const matches=query(rows,'林澄的NPC目标');
 assert.equal(matches.length,1);
 assert.match(matches[0].line,/开书店.*目标人物：林澄/);
 assert.doesNotMatch(matches[0].line,/陈晴|远行|旅行/);
 assert.equal(query(rows,'林澄的NPC目标',['伏笔']).length,0);
 const item=query(rows,'未明确归属')[0];
 assert.doesNotMatch(item.line,/目标人物：/);
});
test('stages retain previous milestone source but old progress and actions do not become new phase progress',()=>{
 const rows={...base,g:task(10,{名称:'归乡之路',阶段:'调查'})};
 const item=query(rows,'归乡之路')[0];
 assert.match(item.line,/阶段：调查.*上一明确阶段（不等于已完成）：启程/);
 assert.doesNotMatch(item.line,/登车/);
 assert.deepEqual(find(rows,'归乡之路').fields.阶段进展,undefined);
 assert.ok(item.sources.includes('g')&&item.sources.includes('a'));
 assert.match(find(rows,'归乡之路').history.join('\n'),/登车/);
});
test('explicit reopen retains old history but not completed-cycle action; flashback does not reopen',()=>{
 const rows={...base,g:task(8,{名称:'林澄的独立计划',状态:'已完成'}),h:task(9,{名称:'林澄的独立计划',状态:'进行中'},'','回忆')};
 assert.match(query(rows,'林澄的独立计划')[0].line,/不自动重开/);
 const reopen={...rows,i:task(10,{名称:'林澄的独立计划',状态:'进行中'})};
 assert.doesNotMatch(query(reopen,'林澄的独立计划')[0].line,/寻找店铺/);
 assert.match(find(reopen,'林澄的独立计划').history.join('\n'),/寻找店铺/);
});
test('re-roll, owner clearing and parent source invalidation revalidate exactly',()=>{
 const item=query(base,'林澄的独立计划')[0],entities=buildTraces(base);
 assert.equal(plotStageEvidenceActive(entities,base,categories,item),true);
 const rows={...base,g:task(9,{名称:'林澄的独立计划',目标人物:[],所属线路:[]})};
 const acc=createTraceAccumulator();acc.build(base);let next=acc.update([['g',rows.g]]);
 assert.deepEqual(next,buildTraces(rows));
 assert.equal(plotStageEvidenceActive(next,rows,categories,item),false);
 assert.doesNotMatch(query(rows,'林澄的独立计划')[0].line,/目标人物：|所属线路：/);
 next=acc.update([['g',null]]);assert.equal(plotStageEvidenceActive(next,base,categories,item),true);
 assert.equal(plotStageEvidenceActive(entities,{...base,b:undefined},categories,item),false);
});
test('same-time conflicts fail closed, phase progress does not leak under disputed stage, and review is source-backed',()=>{
 const rows={...base,g:task(7,{名称:'归乡之路',状态:'进行中',阶段:'调查'},'2026-01-01 09:00'),h:task(8,{名称:'归乡之路',状态:'已结束',阶段:'逃离'},'2026年1月1日 09:00')};
 assert.equal(query(rows,'归乡之路').length,0);
 assert.ok(auditContinuity(buildTraces(rows),rows).issues.some(x=>x.field==='状态'&&x.title==='归乡之路'));
 const next={...rows,i:task(9,{名称:'归乡之路',状态:'进行中',阶段:'调查'},'2026-01-01 11:00')};
 assert.match(query(next,'归乡之路')[0].line,/调查/);
});
test('long-unupdated query uses public floor gap, includes legacy unresolved items, not recently updated or closed',()=>{
 const rows={...base,g:task(7,{名称:'旧悬念',状态:'未解决'}),h:task(62,{名称:'归乡之路',阶段进展:'抵达'}),i:task(63,{名称:'旧友支线',状态:'已结束'}),j:at(70,'事件',{名称:'路过小城'}),k:at(200,'人物',{姓名:'秘人',公开:false})};
 const items=query(rows,'长期未解决事项');
 assert.ok(items.length>0&&items.every(x=>x.stale&&x.gap>=50&&x.gap<=70));
 assert.ok(items.some(x=>x.line.includes('旧悬念')));
 assert.ok(items.every(x=>!x.line.includes('归乡之路：')&&!x.line.includes('旧友支线：')));
 const overview=plotStageOverview(buildTraces(rows),rows);
 assert.ok(overview.stale.has(find(rows,'旧悬念').id));
 assert.ok(!overview.stale.has(find(rows,'归乡之路').id));
});
test('hidden, same-name ambiguous, stale and manually overridden records do not become stage evidence',()=>{
 const entities=buildTraces(base),row=find(base,'归乡之路');
 assert.equal(planPlotStage([...entities,{...row,id:'other'}],base,categories,'当前主线').length,0);
 assert.equal(planPlotStage(entities.map(x=>x.id===row.id?{...x,auto:false}:x),base,categories,'当前主线').length,0);
 const privateRows={...base,g:task(9,{名称:'归乡之路',公开:false})};
 assert.equal(query(privateRows,'当前主线').length,0);
 assert.equal(query(base,'当前主线',['事件']).length,0);
});
test('hybrid uses capped stage evidence, deduplicates agenda and skips narrow budgets or archive',()=>{
 const entities=buildTraces(base),options={mode:'smart',categories,causalRows:base,causalEntities:entities,budget:3000};
 const r=hybrid({},entities,'归乡之路',options);
 assert.equal(r.plotStageCount,1);assert.match(r.content,/不预定结局/);
 assert.ok(cost(r.content)<=options.budget&&r.allocation.plotStage<=options.budget*.22);
 assert.equal(r.agendaEvidence.some(x=>x.id===r.plotStageEvidence[0].id),false);
 assert.equal(hybrid({},entities,'归乡之路',{...options,budget:80}).plotStageCount,0);
 assert.equal(hybrid({},entities,'归乡之路',{...options,mode:'archive'}).plotStageCount,0);
});
test('large stage index replay after edits matches complete reconstruction and result limit',()=>{
 const rows={...base};
 for(let i=10;i<1510;i++)rows['k'+i]=task(i,{名称:'线路'+i,类型:'支线',状态:'进行中',阶段:'起点'});
 const acc=createTraceAccumulator();acc.build(rows);
 const changes=[];
 for(let i=10;i<1510;i+=10){const key='k'+i;delete rows[key];changes.push([key,null]);}
 assert.deepEqual(acc.update(changes),buildTraces(rows));
 assert.equal(query(rows,'当前支线').length,3);
});
test('updated optional preset keeps prior RC20/19 prompt recognition',()=>{
 const list=tiers.find(group=>group[0].tag==='table');
 for(const tier of list){
   assert.match(tier.content,/NPC\s+独立目标/);
   const rc20=tier.content.slice(0,tier.content.lastIndexOf('\n'));
   const rc19=rc20.slice(0,rc20.lastIndexOf('\n'));
   assert.equal(isBuiltInContent(tier,rc20),true);
   assert.equal(isBuiltInContent(tier,rc19),true);
   assert.equal(isBuiltInContent(tier,rc20+'自定义'),false);
 }
});
