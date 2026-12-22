import test from 'node:test';
import assert from 'node:assert/strict';
import {historyReferences,locateHistory} from '../history-recall.js';
import {hybrid,buildDocs,cost,planHybridBudget} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
import {sceneQuery} from '../scene.js';
import {searchMemory,searchMemoryTop} from '../recall-search.js';

const row=(floor,content='无关内容',storyTime='时间未确认')=>({sourceMessage:floor,title:'记录'+floor,content,storyTime});
test('explicit references accept full dates and numeric floors, deduplicate, reject uncertain dates',()=>{
 assert.deepEqual(historyReferences('第１２３楼，楼层 123，2024年02月29日，2023-2-29，2月2日，第3章，2026/12/22'),
 [{kind:'floor',value:123},{kind:'date',value:20240229},{kind:'date',value:20261222}]);
 assert.deepEqual(historyReferences('今天、三楼、第4天、楼层 12345678'),[]);
});
test('date endpoints only, no implicit year and no noncanonical row synthesis',()=>{
 const rows={a:row(1,'甲','2026年12月20日 — 2026年12月22日'),b:row(2,'乙','年份待确认｜12月22日'),c:row(3,'丙','2025年12月22日')};
 assert.deepEqual(locateHistory(rows,'2026-12-21').ids,[]);
 assert.deepEqual(locateHistory(rows,'2026-12-22').ids,['s:a']);
 assert.equal(locateHistory(rows,'第99楼').missing,1);
 assert.deepEqual(locateHistory({},'第1楼').ids,[]);
});
test('bounded date recall reports omitted candidates and balances exact floors',()=>{
 const rows=Object.fromEntries(Array.from({length:10},(_,i)=>['k'+i,row(i,'正文','2026年12月22日')]));
 const result=locateHistory(rows,'2026-12-22、第5楼');
 assert.deepEqual(result.ids,['s:k0','s:k5','s:k9']);
 assert.equal(result.matched,2);assert.equal(result.omitted,8);
 assert.equal(locateHistory({...rows,other:row(5)},'第5楼').missing,1);
});
test('explicit floor survives zero lexical scores and visible-text dedup under fixed budget',()=>{
 const body='当年冬夜签下归还钥匙的约定，白禾独自保管原件。';
 const rows={a:row(1,body),b:row(2),c:row(3),d:row(4),e:row(5)};
 const location=locateHistory(rows,'第1楼');
 const docs=buildDocs(rows,[],{mode:'archive'});
 const result=hybrid(rows,[],'第1楼',{docs,scores:docs.map(()=>0),budget:500,mode:'archive',historyReferences:location.ids,historyLocation:location,visible:body});
 assert.ok(result.summaries.includes('a'));assert.equal(result.historyReferenceCount,1);assert.ok(result.estimate<=500);
 assert.ok(result.details.some(d=>d.id==='a'&&d.reason==='明确历史定位'));
 assert.deepEqual(planHybridBudget(500,'第1楼',true,{historyLocation:location}),{budget:500,ceiling:500,reason:'明确楼层/日期定位'});
});
test('missing explicit reference warns without inventing or modifying memory',()=>{
 const rows={a:row(1)},location=locateHistory(rows,'第999楼');
 const result=hybrid(rows,[],'第999楼',{budget:1000,mode:'archive',historyReferences:location.ids,historyLocation:location});
 assert.match(result.content,/没有可唯一核实的有效摘要/);
 assert.equal(result.historyReferenceCount,0);assert.ok(cost(result.content)<=1000);
});
test('50,000-row corpus keeps explicitly requested remote record ahead of saturated lexical candidates',()=>{
 const rows=Object.fromEntries(Array.from({length:50000},(_,i)=>['k'+i,row(i,i===5?'古老契约和信件':'普通内容'.repeat(40))]));
 const options={mode:'archive',budget:800};
 const corpus=createDocumentCorpus(rows,[],options),location=locateHistory(rows,'第5楼');
 const ranks=new Map(Array.from({length:192},(_,i)=>['s:k'+(i+500),1]));
 const docs=corpus.candidates(ranks,{query:'第5楼'}, {},undefined,location.ids);
 assert.ok(docs.some(doc=>doc.id==='s:k5'));assert.ok(docs.length<=512);
 assert.ok(docs.reduce((n,d)=>n+d.search.length+d.line.length,0)<=512*1024);
 const result=hybrid(rows,[],'第5楼',{...options,docs,scores:docs.map(d=>ranks.get(d.id)||0),historyReferences:location.ids,historyLocation:location});
 assert.ok(result.summaries.includes('k5'));assert.ok(result.estimate<=800);
});
test('late related thread gets a bounded reservation before unrelated ledger threads',()=>{
 const rows={a:row(1)};
 const entities=Array.from({length:1000},(_,i)=>({id:'thread'+i,kind:'伏笔',title:'未知支线'+i,fields:{状态:'未解决',人物:['白禾']}}));
 const target={id:'target',kind:'伏笔',title:'地下室的钥匙',fields:{状态:'未解决',人物:['白禾']}};
 entities.push(target);
 const opt={mode:'smart',categories:['伏笔'],budget:1500};
 const corpus=createDocumentCorpus(rows,entities,opt),ranks=new Map([['e:target',100]]);
 const docs=corpus.candidates(ranks,{query:'白禾想起地下室的钥匙',primary:'地下室的钥匙'}, {},undefined);
 assert.ok(docs.some(d=>d.id==='e:target'));
 const out=hybrid(rows,entities,'地下室的钥匙',{...opt,docs,scores:docs.map(d=>ranks.get(d.id)||0)});
 assert.ok(out.selected.includes('target'));assert.ok(out.estimate<=1500);
});
const actor=(id,name,aliases)=>({id:'e:'+id,names:[name,...aliases],actor:{id,name,aliases}});
test('shared or same-name actor aliases never expand to an ambiguous canonical name',()=>{
 const docs=[actor('1','林澄',['小林']),actor('2','林澄',['另一个']),actor('3','陈晴',['队长']),actor('4','白禾',['队长'])];
 let scene=sceneQuery([{is_user:true,mes:'小林'}],docs);
 assert.equal(scene.primary,'小林');assert.equal(scene.ambiguousNameOnly,true);
 scene=sceneQuery([{is_user:true,mes:'队长'}],docs);
 assert.equal(scene.primary,'队长');assert.equal(scene.ambiguousNameOnly,true);
});
test('unique alias expands but overlapping Latin names do not leak shorter alias',()=>{
 const docs=[actor('1','Annabelle',['Ann']),actor('2','Anna',['安娜'])];
 assert.equal(sceneQuery([{is_user:true,mes:'Anna'}],docs).primary,'Anna');
 assert.equal(sceneQuery([{is_user:true,mes:'Ann'}],docs).primary,'Ann\nannabelle');
});
test('ambiguous name with contextual lexical hit does not become a strong factual anchor on either path',async()=>{
 const docs=[{id:'old',kind:'summary',search:'队长 冬天 海边 钥匙 约定'}];
 const scene={primary:'队长',expanded:'队长 冬天 海边 钥匙 约定',hints:['队长'],short:true,nameOnly:true,ambiguousNameOnly:true};
 const a=await searchMemory(docs,scene,async()=>[10]);
 const b=await searchMemoryTop(scene,async()=>[{doc:docs[0],score:10}]);
 for(const r of [a,b]){assert.equal(r.anchor,undefined);assert.notEqual(r.confidence,'strong');}
});
test('assistant context cannot initiate an exact locator',()=>{
 const s=sceneQuery([{is_user:false,mes:'第123楼，2025年12月22日'},{is_user:true,mes:'继续'}],[]);
 assert.equal(locateHistory({a:row(123)},s.user).requested,0);
});
