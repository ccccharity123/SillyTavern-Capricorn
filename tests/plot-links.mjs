import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {indexPlotLinks,openAgenda,plotType} from '../plot-links.js';
import {memoryBackupSnapshot,mergeMemoryBackup} from '../backup.js';

const event=(floor,patch,frame='当前')=>({floor,value:{叙事时态:frame,事件:[patch]}});
const task=(floor,patch,frame='当前')=>({floor,value:{叙事时态:frame,伏笔:[patch]}});
const base={a:event(1,{名称:'回乡',状态:'已完成'}),b:event(2,{名称:'重逢',前因事件:['回乡'],状态:'已完成'}),c:task(3,{名称:'冬至约定',类型:'约定',状态:'待兑现',前因事件:['重逢']})};
const byName=(rows,title)=>rows.find(row=>row.title===title);
function edges(rows,title,sourceActive=()=>true){
 const entities=buildTraces(rows);
 return (indexPlotLinks(entities,()=>true,sourceActive).get(byName(entities,title)?.id)||[]).map(({row,label,source})=>[row.title,label,source]);
}
test('forward and reverse causal edges retain exact originating source',()=>{
 assert.deepEqual(edges(base,'重逢'),[['回乡','前因','b'],['冬至约定','后续','c']]);
 assert.deepEqual(edges(base,'回乡'),[['重逢','后续','b']]);
 assert.deepEqual(edges(base,'冬至约定'),[['重逢','前因','c']]);
 assert.deepEqual(edges(base,'回乡',key=>key!=='b'),[]);
});
test('replayed source changes and explicit empty arrays clear edges; flashbacks do not',()=>{
 const rows={...base,d:event(4,{名称:'重逢',前因事件:[]}),e:event(5,{名称:'重逢',前因事件:['回乡']},'回忆')};
 const acc=createTraceAccumulator();
 let entities=acc.build(rows);
 assert.deepEqual(entities,buildTraces(rows));
 assert.deepEqual(edges(rows,'回乡'),[]);
 delete rows.d;
 entities=acc.update([['d',null]]);
 assert.deepEqual(entities,buildTraces(rows));
 assert.deepEqual(edges(rows,'回乡'),[['重逢','后续','b']]);
 delete rows.a;
 assert.deepEqual(edges(rows,'重逢'),[['冬至约定','后续','c']]);
});
test('no graph link inferred from prose, mismatched title, hidden or ambiguous events',()=>{
 const prose={...base,b:event(2,{名称:'重逢',原因:'回乡',关联事件:['回乡途中']})};
 assert.deepEqual(edges(prose,'回乡'),[]);
 const hidden={...base,d:event(4,{名称:'回乡',秘密:'私事'})};
 assert.deepEqual(edges(hidden,'重逢'),[['冬至约定','后续','c']]);
 const entities=buildTraces(base);
 const duplicate={...byName(entities,'回乡'),id:'other'};
 const links=indexPlotLinks([...entities,duplicate]);
 assert.equal(links.get(byName(entities,'重逢').id).some(edge=>edge.row.title==='回乡'),false);
});
test('goal and promise agenda follows explicit state, never real clock or flashback',()=>{
 const rows={...base,d:task(4,{名称:'找工作',类型:'阶段目标',状态:'进行中',期限:'1900-01-01'}),e:task(5,{名称:'冬至约定',状态:'已兑现'}),f:task(6,{名称:'冬至约定',状态:'待兑现'},'回忆')};
 const agenda=openAgenda(buildTraces(rows));
 assert.deepEqual(agenda.map(row=>[row.title,plotType(row)]),[['找工作','阶段目标']]);
 assert.deepEqual(openAgenda(buildTraces(rows),()=>false),[]);
});
test('manual agenda type survives backup and merge',()=>{
 const row={id:'goal',kind:'伏笔',title:'找工作',status:'进行中',plotType:'阶段目标',sources:[]};
 const saved=memoryBackupSnapshot('chat',{archiveUI:{dossier:[row]}});
 assert.equal(mergeMemoryBackup({},saved.data).archiveUI.dossier[0].plotType,'阶段目标');
 assert.equal(plotType(row),'阶段目标');
});
