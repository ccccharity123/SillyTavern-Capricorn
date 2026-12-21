import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces} from '../traces.js';
import {auditContinuity,reviewContinuity,auditReferenceGaps,relevantContinuity,updateConflictReview} from '../continuity.js';
import {hybrid,cost} from '../hybrid.js';
import {memoryBackupSnapshot,mergeMemoryBackup} from '../backup.js';

const at=(floor,kind,patch,time='',frame='当前')=>({floor,value:{叙事时态:frame,时间:time,[kind]:[patch]}});
const person=(floor,patch,time='',frame='当前')=>at(floor,'人物',{姓名:'林澄',...patch},time,frame);
const base={
 a:person(1,{血型:'A型',出生日期:'2000年1月1日',状态:'在家'}),
 b:person(2,{血型:'a',出生日期:'2000-01-01',状态:'上班'}),
 c:person(3,{血型:'B型',状态:'回家'}),
 d:person(4,{血型:'未知'}),
 e:person(5,{血型:'O型'},'','回忆'),
};
const audit=(rows=base,reviewed=[])=>auditContinuity(buildTraces(rows),rows,{reviewed});
test('stable discrepancy is distinguished from formatting, ordinary progression, unknown and flashback',()=>{
 const original=JSON.stringify(base);
 const result=audit();
 assert.equal(result.total,1);
 const issue=result.issues[0];
 assert.equal(issue.field,'血型');assert.equal(issue.first.source,'a');assert.equal(issue.second.source,'c');
 assert.equal(issue.first.value,'A型');assert.equal(issue.second.value,'B型');
 assert.equal(JSON.stringify(base),original);
});
test('same moment or same floor is a review candidate, but later normal state resolves dynamic alert',()=>{
 const rows={
  a:at(1,'物品',{名称:'怀表',持有者:'甲'},'2026年1月1日 10:00'),
  b:at(2,'物品',{名称:'怀表',持有者:'乙'},'2026年1月1日 11:00'),
  c:at(3,'物品',{名称:'怀表',持有者:'丙'},'2026-01-01 10:00'),
 };
 const issue=audit(rows).issues[0];
 assert.equal(issue.kind,'同一明确时刻不同值');assert.equal(issue.first.source,'a');
 assert.equal(audit({...rows,d:at(4,'物品',{名称:'怀表',持有者:'丁'},'2026年1月1日 12:00')}).total,0);
 const single={a:{floor:1,value:{关系:[{名称:'两人关系',状态:'朋友'},{名称:'两人关系',状态:'恋人'}]}}};
 assert.equal(audit(single).issues[0].kind,'同楼不同值');
});
test('different explicit times in same floor and date-only changes are not contradictions',()=>{
 const rows={a:{floor:1,value:{物品:[{名称:'怀表',持有者:'甲',时间:'2026年1月1日 10:00'},{名称:'怀表',持有者:'乙',时间:'2026年1月1日 11:00'}]}},
 b:at(2,'物品',{名称:'怀表',持有者:'丙'},'2026年1月1日')};
 assert.equal(audit(rows).total,0);
});
test('review marks are version-specific, reversible and survive memory backup',()=>{
 const issue=audit().issues[0],reviewed=updateConflictReview([],issue.id,true);
 assert.equal(audit(base,reviewed).pending,0);
 assert.deepEqual(updateConflictReview(reviewed,issue.id,false),[]);
 const changed={...base,c2:base.c};delete changed.c;
 assert.equal(audit(changed,reviewed).pending,1);
 const saved=memoryBackupSnapshot('scope',{archiveUI:{conflictReviewed:reviewed}});
 const restored=mergeMemoryBackup({},saved.data);
 assert.deepEqual(restored.archiveUI.conflictReviewed,reviewed);
 assert.equal(updateConflictReview(Array.from({length:220},(_,i)=>String(i)),issue.id,true).length,200);
});
test('no conflict leaks from restricted, hidden, stale or overridden entity histories',()=>{
 const hidden={...base,f:person(6,{秘密:'私密',血型:'AB型'}),g:person(7,{公开:true,血型:'O型'})};
 assert.equal(audit(hidden).total,0);
 const rows=buildTraces(base);
 assert.equal(auditContinuity(rows,{...base,c:undefined}).total,0);
 assert.equal(auditContinuity(rows.map(r=>({...r,auto:false})),base).total,0);
 assert.equal(auditContinuity(buildTraces(base,{[rows[0].id]:true}),base).total,0);
});
test('dangling explicit link is review-only and disappears when target is available or reference cleared',()=>{
 const rows={a:at(1,'事件',{名称:'重逢',前因事件:['回乡']})};
 const gap=auditReferenceGaps(buildTraces(rows),rows);
 assert.equal(gap.length,1);assert.equal(gap[0].first.value,'回乡');
 assert.equal(reviewContinuity(buildTraces(rows),rows).pending,1);
 const resolved={...rows,b:at(2,'事件',{名称:'回乡'})};
 assert.equal(auditReferenceGaps(buildTraces(resolved),resolved).length,0);
 const cleared={...rows,b:at(2,'事件',{名称:'重逢',前因事件:[]})};
 assert.equal(reviewContinuity(buildTraces(cleared),cleared).total,0);
});
test('generation only injects relevant unreviewed warning, no old values or invented links, within budget',()=>{
 const entities=buildTraces(base),categories=['人物'];
 const options={mode:'smart',budget:2000,categories,causalRows:base,causalEntities:entities};
 assert.equal(relevantContinuity(entities,base,categories,'其他人').length,0);
 const result=hybrid({},entities,'林澄的血型',options);
 assert.equal(result.conflictCount,1);
 assert.match(result.content,/记忆待核对/);
 assert.match(result.content,/第 1 \/ 3 楼记录不同/);
 assert.ok(result.allocation.conflict<=options.budget*.12);
 assert.ok(cost(result.content)<=options.budget);
 assert.equal(hybrid({},entities,'林澄', {...options,conflictReviewed:[audit().issues[0].id]}).conflictCount,0);
 assert.equal(hybrid({},entities,'林澄',{...options,mode:'archive'}).conflictCount,0);
 assert.equal(hybrid({},entities,'林澄',{...options,budget:100}).conflictCount,0);
});
test('large ledger full review and query-local review keep source and result sizes bounded',()=>{
 const rows={...base};
 for(let i=0;i<10000;i++)rows['k'+i]=at(i+6,'人物',{姓名:'角色'+i,血型:'A'});
 const entities=buildTraces(rows);
 const report=reviewContinuity(entities,rows);
 assert.equal(report.total,1);
 assert.equal(relevantContinuity(entities,rows,['人物'],'林澄').length,1);
});
