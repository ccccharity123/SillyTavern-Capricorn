import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {buildCastNetwork,castFocus,castSelection,castLine,castDirect} from '../cast-network.js';
import {buildDocs,hybrid,cost} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
import {knowledgeForCharacter} from '../weave.js';
import {speakingCharacter} from '../viewpoint.js';
const at=(floor,kind,patch,frame='当前')=>({floor,value:{叙事时态:frame,[kind]:[patch]}});
const base={
 a:at(1,'人物',{姓名:'林澄',别名:['阿澄','队长']}),
 b:at(2,'人物',{姓名:'陈晴',别名:['队长','林澄']}),
 c:at(3,'人物',{姓名:'白禾',别名:['小白']}),
 d:at(4,'关系',{名称:'三人同行',人物:['林澄','陈晴','白禾'],状态:'同行'}),
 e:at(5,'事件',{名称:'旧约',人物:['林澄','阿澄','未建档者']}),
 f:at(6,'成长',{名称:'白禾成长',人物:['白禾'],阶段:'新阶段'}),
 g:at(7,'伏笔',{名称:'秘密事件',人物:['陈晴'],秘密:'隐藏内容'}),
};
const cats=['人物','关系','事件','成长','伏笔'];
const make=rows=>buildCastNetwork(buildTraces(rows),rows);
const person=(network,title)=>[...network.persons.values()].find(r=>r.title===title);
test('exact names and unique aliases resolve; shared and shadowing aliases do not merge people',()=>{
 const graph=make(base),lin=person(graph,'林澄'),chen=person(graph,'陈晴');
 assert.deepEqual([...castFocus(graph,'阿澄').ids],[lin.id]);
 assert.deepEqual([...castFocus(graph,'林澄').ids],[lin.id]);
 assert.equal(castFocus(graph,'队长').ids.size,0);
 assert.ok(castFocus(graph,'队长').ambiguous.has('队长'));
 assert.notEqual(lin.id,chen.id);
 const docs=buildDocs({},buildTraces(base),{mode:'smart',categories:cats});
 const focus=castFocus(graph,'阿澄');
 assert.equal(castDirect(docs.find(d=>d.key===lin.id),graph,focus,'阿澄'),true);
 assert.equal(castDirect(docs.find(d=>d.key===chen.id),graph,focus,'阿澄'),false);
 assert.ok(!docs.filter(d=>d.actor).some(d=>castDirect(d,graph,castFocus(graph,'队长'),'队长')));
});
test('multi-person relationship remains a single verified group, aliases and unregistered participants are unresolved',()=>{
 const graph=make(base),lin=person(graph,'林澄');
 const edges=graph.byPerson.get(lin.id);
 const group=edges.find(e=>e.row.title==='三人同行'),event=edges.find(e=>e.row.title==='旧约');
 assert.equal(group.ids.length,3);assert.equal(group.source,'d');assert.equal(group.floor,4);
 assert.match(castLine(graph,group),/林澄、陈晴、白禾/);
 assert.equal(event.ids.length,1);assert.deepEqual(event.unresolved,['阿澄','未建档者']);
 assert.equal([...graph.links.values()].some(e=>e.row.title==='秘密事件'),false);
 assert.equal(castSelection(graph,'阿澄',cats).edges.some(e=>e.row.title==='白禾成长'),false);
});
test('latest explicit participation owns the graph; flashback, deletion, empty arrays and privacy preserve consistency',()=>{
 const changed={...base,h:at(8,'关系',{名称:'三人同行',人物:['陈晴','白禾']}),i:at(9,'关系',{名称:'三人同行',人物:['林澄']},'回忆')};
 const acc=createTraceAccumulator();let rows=acc.build(changed);
 let graph=buildCastNetwork(rows,changed);
 assert.equal(graph.byPerson.get(person(graph,'林澄').id).some(e=>e.row.title==='三人同行'),false);
 assert.equal([...graph.links.values()].find(e=>e.row.title==='三人同行').source,'h');
 delete changed.h;rows=acc.update([['h',null]]);
 assert.deepEqual(rows,buildTraces(changed));
 graph=buildCastNetwork(rows,changed);
 assert.equal([...graph.links.values()].find(e=>e.row.title==='三人同行').source,'d');
 const clear={...changed,j:at(10,'关系',{名称:'三人同行',人物:[]})};
 assert.equal([...make(clear).links.values()].some(e=>e.row.title==='三人同行'),false);
 const restrict={...changed,j:at(10,'人物',{姓名:'林澄',秘密:'隐藏'})};
 assert.equal(person(make(restrict),'林澄'),undefined);
});
test('longer overlapping names and Latin boundaries do not select the wrong person',()=>{
 const rows={a:at(1,'人物',{姓名:'小林澄'}),b:at(2,'人物',{姓名:'林澄'}),c:at(3,'人物',{姓名:'Ann'}),d:at(4,'人物',{姓名:'Anna'})};
 const graph=make(rows);
 assert.deepEqual([...castFocus(graph,'小林澄').ids],[person(graph,'小林澄').id]);
 assert.deepEqual([...castFocus(graph,'Anna arrived').ids],[person(graph,'Anna').id]);
});
test('same bounded public relationship recall works in normal and sharded retrieval',()=>{
 const entities=buildTraces(base),network=buildCastNetwork(entities,base),options={mode:'smart',budget:3000,categories:cats,castNetwork:network};
 const query='阿澄',docs=buildDocs({},entities,options);
 const one=hybrid({},entities,query,{...options,docs});
 const rows=Object.fromEntries(Array.from({length:4100},(_,i)=>['k'+i,{sourceMessage:i,title:'背景',content:'普通背景'}]));
 const corpus=createDocumentCorpus(rows,entities,options);
 const candidates=corpus.candidates(new Map(),{query,primary:query},{});
 const two=hybrid(rows,entities,query,{...options,docs:candidates,scores:candidates.map(()=>0)});
 for(const out of [one,two]){
  assert.ok(out.castCount>0);assert.match(out.content,/人物关系网络/);
  assert.match(out.content,/三人同行：参与人物 林澄、陈晴、白禾/);
  assert.ok(out.allocation.cast<=options.budget*.15);
  assert.ok(cost(out.content)<=options.budget);
 }
 assert.equal(one.castCount,two.castCount);
 const ambiguous=hybrid({},entities,'队长',options);
 assert.equal(ambiguous.castCount,0);assert.equal(ambiguous.castAmbiguous,true);
 assert.match(ambiguous.content,/称谓存在多个候选人物/);
});
test('private knowledge is never a cast edge and group mode still has no private speaking identity',()=>{
 const ledger={knowledge:[{id:'knowledge:1:0',title:'秘密',fact:'私密事实',public:false,knowers:['林澄'],beliefs:[],knowersSource:'a'}]};
 assert.equal(knowledgeForCharacter(ledger).length,0);
 assert.equal(knowledgeForCharacter(ledger,'林澄').length,1);
 assert.equal(knowledgeForCharacter(ledger,'陈晴').length,0);
 assert.equal(speakingCharacter({groupId:'group',characterId:0,characters:[{name:'林澄'}],name2:'林澄'}),'');
 assert.equal(make(base).links.has('knowledge:1:0'),false);
});
test('duplicate canonical name is not linked and many-NPC graph has bounded balanced focus',()=>{
 const entities=buildTraces(base),lin=entities.find(row=>row.title==='林澄');
 const duplicate=buildCastNetwork([...entities,{...lin,id:'duplicate'}],base);
 assert.equal(castFocus(duplicate,'林澄').ids.size,0);
 assert.equal(duplicate.byPerson.has(lin.id),false);
 const rows={...base};
 for(let i=0;i<10000;i++)rows['k'+i]=at(10+i,'事件',{名称:'林澄支线'+i,人物:['林澄']});
 const graph=make(rows),selection=castSelection(graph,'林澄和白禾',cats);
 assert.ok(selection.edges.length<=6);
 assert.ok(selection.edges.some(e=>e.row.title==='白禾成长'||e.row.title==='三人同行'));
 assert.ok(selection.edges.filter(e=>e.row.title.startsWith('林澄支线')).length<=3);
});
