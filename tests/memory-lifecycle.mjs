import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces,createTraceAccumulator} from '../traces.js';
import {createImportanceIndex,summaryImportance} from '../memory-priority.js';
import {buildDocs,hybrid,cost,summaryProjection,summaryEventKey} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
import {echoVersion,retainEcho,recallTurnKey,echoLimit} from '../memory-lifecycle.js';
const at=(floor,kind,patch,time='',frame='当前')=>({floor,value:{叙事时态:frame,时间:time,[kind]:[patch]}});
const summary=(floor,content='远期海边线索',title='摘要'+floor,storyTime='2026年12月22日')=>({sourceMessage:floor,title,content,storyTime});
const source={
 a:at(1,'人物',{姓名:'林澄',存活状态:'存活',身份:'学生'}),
 b:at(2,'物品',{名称:'怀表',持有者:'甲'}),
 c:at(3,'关系',{名称:'两人关系',状态:'朋友'}),
 d:at(4,'伏笔',{名称:'旧约',状态:'未解决',阶段:'起点'}),
 e:at(5,'人物',{姓名:'林澄',身份:'医生'}),
 f:at(6,'物品',{名称:'怀表',持有者:'乙'}),
 g:at(7,'关系',{名称:'两人关系',状态:'恋人'}),
 h:at(8,'伏笔',{名称:'旧约',阶段:'调查'}),
 i:at(9,'关系',{名称:'两人关系',状态:'恋人'}),
 j:at(10,'事件',{名称:'旅行',事件阶段:'计划中'}),
 k:at(11,'事件',{名称:'旅行',事件阶段:'已发生'}),
};
const cats=['人物','物品','关系','伏笔','事件'];
const summaries=Object.fromEntries(Object.entries(source).map(([k,r])=>[k,summary(r.floor)]));
const index=(rows=source,records=summaries)=>createImportanceIndex(records,buildTraces(rows),rows,cats);
test('public current identity, ownership, relationship and active stage sources protected, repeated observations unweighted',()=>{
 const idx=index();
 for(const k of ['e','f','g','d','h'])assert.ok(summaryImportance(k,{},idx).protection?.length,k);
 assert.equal(summaryImportance('b',{},idx).protection,undefined);
 assert.equal(summaryImportance('c',{},idx).protection,undefined);
 assert.equal(summaryImportance('i',{},idx).level,'normal');
 assert.equal(summaryImportance('j',{},idx).level,'normal');
 assert.equal(summaryImportance('k',{},idx).level,'high');
 assert.equal(summaryImportance('f',{f:{priority:'low'}},idx).protection,undefined);
 assert.equal(summaryImportance('f',{f:{star:true,priority:'low'}},idx).level,'high');
});
test('closing, rerolling and revoking sources changes protection without deleting historical evidence',()=>{
 const rows={...source,z:at(12,'伏笔',{名称:'旧约',状态:'已完成'})};
 const records={...summaries,z:summary(12)},before=JSON.stringify([rows,records]);
 const closed=index(rows,records);
 assert.equal(summaryImportance('d',{},closed).protection,undefined);
 assert.equal(summaryImportance('d',{},closed).level,'high');
 assert.equal(summaryImportance('h',{},closed).protection,undefined);
 assert.equal(JSON.stringify([rows,records]),before);
 const acc=createTraceAccumulator();acc.build(rows);delete rows.z;
 const restored=acc.update([['z',null]]);
 assert.deepEqual(restored,buildTraces(rows));
 assert.ok(index(rows,records).get('d').protection.length);
 delete rows.f;
 assert.ok(index(rows,records).get('b').protection.length);
 assert.equal(index(rows,records).has('f'),false);
});
test('conflicting, private, missing and unknown current state cannot gain current protection',()=>{
 const rows={...source,l:at(12,'物品',{名称:'怀表',持有者:'甲'},'2026-12-22 09:00'),m:at(13,'物品',{名称:'怀表',持有者:'丙'},'2026-12-22 09:00'),n:at(14,'人物',{姓名:'林澄',身份:'未知'}),o:at(15,'关系',{名称:'两人关系',公开:false})};
 const records={...summaries,l:summary(12),m:summary(13),n:summary(14),o:summary(15)};
 const idx=index(rows,records);
 for(const k of ['b','f','l','m','e','c','g'])assert.equal(idx.get(k)?.protection,undefined,k);
 assert.equal(createImportanceIndex(summaries,buildTraces(source),{...source,f:undefined},cats).has('f'),false);
});
test('relevant protected source at rank 35 gets bounded reservation in both paths; unrelated protection does not enter',()=>{
 const rows=Object.fromEntries(Array.from({length:100},(_,i)=>['k'+i,summary(i,i===35?'海边旧约：归还怀表':'海边旧约 '+i)]));
 const importance=new Map([['k35',{score:2,reasons:['当前关系'],protection:['当前关系关键依据']}],['k80',{score:2,reasons:['未结事项'],protection:['当前未结事项起点']}]]);
 const options={mode:'smart',categories:[],budget:2100,importance};
 const docs=buildDocs(rows,[],options),corpus=createDocumentCorpus(rows,[],options),scores=docs.map(d=>Number(d.key.slice(1))<=35?100-Number(d.key.slice(1)):0);
 const result=hybrid(rows,[],'海边旧约归还怀表',{...options,docs,scores});
 assert.ok(result.summaries.includes('k35'));
 assert.ok(!result.summaries.includes('k80'));
 assert.ok(result.reservedPriorityTokens>0&&result.reservedPriorityTokens<=options.budget*.18);
 assert.ok(result.protectedCount>=1&&cost(result.content)<=options.budget);
 assert.deepEqual(corpus.resolve('s:k35'),docs.find(d=>d.key==='k35'));
 const ranks=new Map(Array.from({length:36},(_,i)=>['s:k'+i,100-i]));
 assert.ok(corpus.candidates(ranks,{query:'海边旧约归还怀表'},{}).some(d=>d.key==='k35'));
});
test('only actually injected records get versioned bounded echo; blank budget gets none',()=>{
 const rows=Object.fromEntries(Array.from({length:50},(_,i)=>['k'+i,summary(i,'相关线索'+i+'。'.repeat(50))]));
 const options={mode:'smart',categories:[],budget:300,importance:new Map()},docs=buildDocs(rows,[],options),scores=docs.map(()=>10);
 const result=hybrid(rows,[],'相关线索',{...options,docs,scores});
 assert.ok(result.summaries.length<10);
 assert.ok(Object.keys(result.echo).every(id=>result.summaries.includes(id.slice(2))));
 assert.ok(Object.keys(result.echo).length<=echoLimit);
 assert.equal(Object.keys(hybrid(rows,[],'相关线索',{...options,docs,scores,budget:0}).echo).length,0);
 for(const id of Object.keys(result.echo))assert.equal(result.echoEvidence[id],echoVersion(docs.find(d=>d.id===id)));
});
test('echo source/text revisions, closed threads and repeated actual turns invalidate or decay correctly',()=>{
 const row=summary(3,'洋房的钥匙'),doc=summaryProjection('a',row),prev={'s:a':2},versions={'s:a':echoVersion(doc)};
 assert.equal(retainEcho([doc],prev,versions,true)['s:a'],1);
 assert.equal(retainEcho([doc],prev,versions,false)['s:a'],2);
 assert.equal(retainEcho([summaryProjection('a',{...row,content:'新的内容'})],prev,versions)['s:a'],undefined);
 assert.equal(retainEcho([],prev,versions)['s:a'],undefined);
 const closed={id:'e:t',kind:'entity',thread:{status:'已结束'},mainline:false,line:'关闭'};
 assert.equal(retainEcho([closed],{'e:t':3},undefined)['e:t'],undefined);
 assert.notEqual(recallTurnKey([{}],'继续'),recallTurnKey([{},{}],'继续'));
 assert.equal(recallTurnKey([{}],'继续'),recallTurnKey([{}],'继续'));
});
test('pure echo bounded in count and tokens, decays, low priority excludes carryover',()=>{
 const rows=Object.fromEntries(Array.from({length:8},(_,i)=>['k'+i,summary(i,'历史'+i)]));
 const options={mode:'smart',categories:[],budget:2000,importance:new Map(),meta:{k0:{priority:'low'}}};
 const docs=buildDocs(rows,[],options),old=Object.fromEntries(docs.map(d=>[d.id,2])),versions=Object.fromEntries(docs.map(d=>[d.id,echoVersion(d)]));
 const result=hybrid(rows,[],'不相关',{...options,docs,scores:docs.map(()=>0),echo:old,echoEvidence:versions,advance:true});
 assert.ok(result.echoOnlyCount<=2);
 assert.ok(!result.summaries.includes('k0'));
 assert.ok(Object.values(result.echo).every(v=>v<=1));
 assert.ok(cost(result.content)<=options.budget);
});
test('same-date exact duplicates dedup even if shortened, but explicit requested floors and stars remain independently retrievable',()=>{
 const body='海边旧约和怀表。'+('很详细的重复日常描写。').repeat(70);
 const rows={a:summary(1,body,'剧情摘要 1'),b:summary(2,body,'剧情摘要 2'),c:summary(3,'新的进展','剧情摘要 3')};
 const opts={mode:'smart',categories:[],budget:650,importance:new Map()};
 const normal=hybrid(rows,[],'海边旧约',opts);
 assert.equal(normal.summaries.filter(k=>k==='a'||k==='b').length,1);
 assert.ok(normal.duplicateCount>=1);
 const explicit=hybrid(rows,[],'海边旧约',{...opts,budget:4000,historyReferences:['s:a','s:b']});
 assert.ok(explicit.summaries.includes('a')&&explicit.summaries.includes('b'));
 const pinned=hybrid(rows,[],'海边旧约',{...opts,budget:4000,meta:{a:{star:true},b:{star:true}}});
 assert.ok(pinned.summaries.includes('a')&&pinned.summaries.includes('b'));
});
test('partial dates, uncertain or ranged times, different exact body or day not deduplicated',()=>{
 const body='一段很长的重复内容，但不同时间再次出现可能确实发生。';
 const a=summaryProjection('a',summary(1,body));
 assert.ok(summaryEventKey(a));
 for(const time of ['12月22日','2026年12月22日 至 2026年12月23日','2026年12月22日 未确认','时间未确认'])assert.equal(summaryEventKey({...a,storyTime:time}),null);
 assert.notEqual(summaryEventKey(a),summaryEventKey({...a,body:body+'另一个结果'}));
 assert.notEqual(summaryEventKey(a),summaryEventKey({...a,storyTime:'2026年12月23日'}));
});
test('chapter snippets and ordinary summaries share duplicate identity even when excerpts are partial',()=>{
 const body='海边旧约归还怀表。'+('很详细的重复日常描写。').repeat(60);
 const rows=Object.fromEntries(Array.from({length:24},(_,i)=>['k'+i,summary(i,i<2?body:'普通记录'+i,i<2?'剧情摘要 '+i:'记录'+i)]));
 const options={mode:'archive',categories:[],budget:1800,layers:true};
 const docs=buildDocs(rows,[],options),chapter=docs.find(d=>d.kind==='chapter'),scores=docs.map(d=>d.id===chapter.id?100:d.key==='k0'||d.key==='k1'?1:0);
 const result=hybrid(rows,[],'海边旧约',{...options,docs,scores});
 const all=[...result.summaries,...result.details.filter(d=>d.reason==='章节索引').flatMap(d=>d.sources||[])];
 assert.ok(all.filter(k=>k==='k0'||k==='k1').length<=1);
 assert.ok(cost(result.content)<=options.budget);
});
