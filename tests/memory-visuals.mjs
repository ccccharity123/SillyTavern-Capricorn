import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces} from '../traces.js';
import {rawTableRows,currentTableRows,visibleColumns,relationshipGraph,relationshipFocus,eventEntries,mountMemoryVisuals} from '../memory-visuals.js';
import {tiers,isBuiltInContent,visualLedgerGuidance} from '../preset.js';
const row=(floor,value)=>({floor,value});
const base={
 a:row(1,{时间:'2024年5月1日 09:00',人物:[{姓名:'林澄',身份:'记者'},{姓名:'陈晴',身份:'医生'},{姓名:'白禾',身份:'学生'}]}),
 b:row(2,{时间:'2024年5月2日 10:00',关系:[{名称:'三人同行',人物:['林澄','陈晴','白禾'],类型:'同行'},{名称:'未核实',人物:['林澄','未知人物'],状态:'认识'}]}),
 c:row(3,{事件:[{名称:'归还钥匙',事件阶段:'计划中',人物:['林澄'],时间:'2024年5月4日 10:00'},{名称:'往事',事件阶段:'已发生',叙事时态:'回忆',时间:'2023年1月3日 12:00',内容:'旧事'}]}),
 d:row(4,{事件:[{名称:'归还钥匙',事件阶段:'已发生',时间:'2024年5月5日 14:00',人物:['陈晴'],结果:'交还'}]}),
 e:row(5,{事件:[{名称:'未记日期',内容:'发生变化'},{名称:'假设',叙事时态:'假设',事件阶段:'已发生'},{名称:'私密',公开:false,内容:'隐藏'}],认知:[{名称:'秘密',公开:false,客观事实:'隐藏'}]}),
 f:row(6,{}),
};
const ledger=(rows=base,hidden={})=>({rows,entities:buildTraces(rows,hidden)});
test('raw table renders one row per structured item, retains unknown fields and original private cognition for explicit raw review',()=>{
 const rows=rawTableRows(ledger());assert.equal(rows.filter(r=>r.kind==='人物').length,3);
 assert.equal(rows.find(r=>r.title==='往事').frame,'回忆');
 assert.equal(rows.find(r=>r.title==='归还钥匙'&&r.floor===4).when,'2024年5月5日 14:00');
 assert.ok(rows.some(r=>r.kind==='认知'));assert.ok(rows.some(r=>r.kind==='无增量'));assert.equal(rows[0].floor,6);
});
test('current grid is current projection, with stable names, event phase, readable manual records',()=>{
 const l=ledger();const rows=currentTableRows(l,[...l.entities,{id:'manual',kind:'人物',title:'手动姓名',body:'手写',sources:[]}]);
 assert.equal(rows.filter(r=>r.title==='归还钥匙').length,1);assert.equal(rows.find(r=>r.title==='归还钥匙').fields.事件阶段,'已发生（明确记录）');
 assert.ok(!rows.some(r=>['秘密','私密','往事'].includes(r.title)));
 assert.equal(rows.find(r=>r.title==='手动姓名').manual,true);
 assert.ok(visibleColumns(rows.filter(r=>r.kind==='人物'),'人物').includes('身份'));
});
test('graph preserves triad as one hyperedge; unresolved participants are not inferred or merged; event participation is not a relation',()=>{
 const l=ledger(),g=relationshipGraph(l,l.entities),id=[...g.persons.values()].find(p=>p.title==='林澄').id;
 const edges=relationshipFocus(g,id);assert.equal(edges.length,2);
 assert.equal(edges.find(e=>e.row.title==='三人同行').ids.length,3);
 assert.deepEqual(edges.find(e=>e.row.title==='未核实').unresolved,['未知人物']);
 assert.ok(!edges.some(e=>e.row.kind==='事件'));
});
test('timeline chronological explicit dates then unknown, preserves past-only events, phase and source',()=>{
 const rows=eventEntries(ledger());assert.deepEqual(rows.map(r=>r.title),['往事','归还钥匙','归还钥匙','未记日期']);
 assert.deepEqual(rows.map(r=>r.stage),['occurred','planned','occurred','legacy']);assert.equal(rows[2].key,'d');
 assert.equal(eventEntries(ledger(),{phase:'occurred'}).length,2);assert.equal(eventEntries(ledger(),{query:'钥匙'}).length,2);
 assert.equal(eventEntries(ledger(),{byDate:false})[0].floor,3);
});
test('timeline excludes hidden, restricted and removed sources, no invented occurrence',()=>{
 const changed={...base,g:row(7,{事件:[{名称:'归还钥匙',公开:false}]})};assert.ok(!eventEntries(ledger(changed)).some(r=>r.title==='归还钥匙'));
 const hid={'trace:事件:归还钥匙':true};assert.ok(!eventEntries(ledger(base,hid),{hidden:hid}).some(r=>r.title==='归还钥匙'));
 const deleted={...base};delete deleted.d;assert.ok(!eventEntries(ledger(deleted)).some(r=>r.key==='d'));
});
test('same moment conflicting event phases are marked uncertain rather than fact',()=>{
 const rows={a:row(1,{事件:[{名称:'争议',时间:'2024年5月1日 12:00',事件阶段:'已发生'}]}),b:row(2,{事件:[{名称:'争议',时间:'2024年5月1日 12:00',事件阶段:'已取消'}]})};
 const result=eventEntries(ledger(rows));assert.ok(result.length===2&&result.every(x=>x.stage==='uncertain'&&x.conflict));
});
test('all built-in table tiers retain prior exact built-in recognition and use same schema for visuals',()=>{
 for(const tier of tiers[1]){
  assert.ok(tier.content.endsWith(visualLedgerGuidance));assert.ok(isBuiltInContent(tier,tier.content));
  assert.ok(isBuiltInContent(tier,tier.content.slice(0,-('\n'+visualLedgerGuidance).length)));
  assert.ok(!isBuiltInContent(tier,tier.content+'自定义'));
 }
});
