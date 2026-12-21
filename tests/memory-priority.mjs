import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTraces} from '../traces.js';
import {createImportanceIndex,summaryImportance} from '../memory-priority.js';
import {buildDocs,hybrid,cost,excerpt} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
import {memoryBackupSnapshot,mergeMemoryBackup} from '../backup.js';

const at=(floor,kind,patch,frame='当前')=>({floor,value:{叙事时态:frame,[kind]:[patch]}});
const source={
 a:at(1,'关系',{名称:'二人关系',状态:'朋友'}),
 b:at(2,'关系',{名称:'二人关系',状态:'恋人'}),
 c:at(3,'关系',{名称:'二人关系',状态:'恋人'}),
 d:at(4,'关系',{名称:'二人关系',状态:'陌生'},'回忆'),
 e:at(5,'伏笔',{名称:'冬夜约定',类型:'约定',状态:'待兑现'}),
 f:at(6,'伏笔',{名称:'冬夜约定',状态:'已兑现'}),
 g:at(7,'事件',{名称:'回家',前因事件:['离乡'],结果:'团聚'}),
 h:at(8,'成长',{名称:'独立生活',阶段:'第一阶段'}),
 i:at(9,'成长',{名称:'独立生活',阶段:'第二阶段'}),
};
const categories=['关系','伏笔','事件','成长'];
const summary=(floor,content='原始记忆')=>({sourceMessage:floor,title:'摘要'+floor,content});
const summaries=Object.fromEntries(Object.entries(source).map(([k,row])=>[k,summary(row.floor)]));
test('structured public transitions and promises receive importance, not repeated states or flashbacks',()=>{
 const before=JSON.stringify([source,summaries]),rows=buildTraces(source);
 const index=createImportanceIndex(summaries,rows,source,categories);
 for(const k of ['b','e','f','g','i'])assert.equal(summaryImportance(k,{},index).level,'high',k);
 assert.equal(summaryImportance('a',{},index).level,'significant');
 assert.equal(summaryImportance('h',{},index).level,'significant');
 for(const k of ['c','d'])assert.equal(summaryImportance(k,{},index).level,'normal');
 assert.equal(JSON.stringify([source,summaries]),before);
});
test('replay, hidden sources, disabled categories and changed source version remove or re-evaluate importance',()=>{
 const hidden={...source,j:at(10,'关系',{名称:'二人关系',秘密:'私密'})};
 const changed={...source,b2:source.b};delete changed.b;
 const rows={...summaries,b2:summaries.b};delete rows.b;
 const index=createImportanceIndex(rows,buildTraces(changed),changed,categories);
 assert.equal(index.has('b'),false);assert.equal(summaryImportance('b2',{},index).level,'high');
 assert.equal(createImportanceIndex(summaries,buildTraces(hidden),hidden,categories).has('b'),false);
 assert.equal(createImportanceIndex(summaries,buildTraces(source),source,['事件']).has('b'),false);
 assert.equal(createImportanceIndex(summaries,buildTraces(source),{...source,b:undefined},categories).has('b'),false);
 const same={...source,b:at(2,'关系',{名称:'二人关系',状态:'朋友'})};
 assert.equal(createImportanceIndex(summaries,buildTraces(same),same,categories).has('b'),false);
 assert.equal(summaryImportance('c',{},createImportanceIndex(summaries,buildTraces(same),same,categories)).level,'high');
});
test('manual priority overrides inference, star protection wins, metadata survives backup',()=>{
 const importance=createImportanceIndex(summaries,buildTraces(source),source,categories);
 const meta={b:{priority:'low'},c:{priority:'high'},d:{priority:'normal',star:true}};
 assert.equal(summaryImportance('b',meta,importance).level,'low');
 assert.equal(summaryImportance('c',meta,importance).level,'high');
 assert.equal(summaryImportance('d',meta,importance).level,'high');
 assert.equal(summaryImportance('b',{b:{priority:'auto'}},importance).level,'high');
 const data=memoryBackupSnapshot('chat',{archiveUI:{meta}});
 assert.deepEqual(mergeMemoryBackup({},data.data).archiveUI.meta,meta);
});
test('normal and sharded projections carry identical priority; relevant priority has bounded candidate reservation',()=>{
 const rows=Object.fromEntries(Array.from({length:4100},(_,i)=>['k'+i,summary(i,'背景'+i+'。'.repeat(900))]));
 const importance=new Map([['k20',{score:3,reasons:['关系状态转折']}]]);
 const options={mode:'smart',categories:[],importance,meta:{k22:{priority:'low'}}};
 const normal=buildDocs(rows,[],options),corpus=createDocumentCorpus(rows,[],options);
 for(const key of ['k20','k22','k4090','k4099'])assert.deepEqual(normal.find(d=>d.key===key),corpus.resolve('s:'+key));
 const ranks=new Map(Array.from({length:192},(_,i)=>['s:k'+(i+1),192-i]));
 const candidates=corpus.candidates(ranks,{query:'背景'}, {});
 assert.ok(candidates.some(d=>d.id==='s:k20'));
 assert.ok(candidates.length<=512);
 assert.ok(candidates.reduce((n,d)=>n+d.search.length+d.line.length,0)<=512*1024);
});
test('relevant high priority beyond ordinary top ten is promoted, irrelevant old priority is not injected',()=>{
 const rows=Object.fromEntries(Array.from({length:40},(_,i)=>['k'+i,summary(i,'剧情线索'+i)]));
 const opts={mode:'smart',categories:[],budget:3500,importance:new Map([['k17',{score:3,reasons:['重点']}],['k18',{score:3,reasons:['重点']} ]])};
 const docs=buildDocs(rows,[],opts);
 const scores=docs.map(d=>Number(d.key.slice(1))<=17?100-Number(d.key.slice(1)):0);
 const out=hybrid(rows,[],'剧情线索',{...opts,docs,scores});
 assert.ok(out.summaries.includes('k17'));
 assert.ok(!out.summaries.includes('k18'));
 assert.ok(out.priorityCount>=1);
 assert.ok(out.estimate<=opts.budget);
});
test('compression protects recent, anchors, strongest hits, stars and high evidence, and preserves raw summaries',()=>{
 const rows=Object.fromEntries(Array.from({length:40},(_,i)=>['k'+i,summary(i,'第'+i+'段。'+('过去的日常。海边旧约。').repeat(50))]));
 for(const i of [0,1,2,4,5,6,7,8,9,30,39])if([0,1,2,39].includes(i))rows['k'+i].content='短记录'+i;
 const original=JSON.stringify(rows);
 const opts={mode:'smart',categories:[],budget:12000,importance:new Map([['k7',{score:3,reasons:['关系变化']}] ]),meta:{k5:{priority:'low'},k6:{star:true}},recallAnchor:'s:k8'};
 const docs=buildDocs(rows,[],opts);
 const scores=docs.map(d=>{const i=Number(d.key.slice(1));return i<=9?100-i:i===30?95:0;});
 const out=hybrid(rows,[],'海边旧约',{...opts,docs,scores});
 const byId=new Map(out.details.map(d=>[d.id,d]));
 assert.equal(byId.get('k5')?.compressed,true);
 assert.equal(byId.get('k4')?.compressed,true);
 for(const k of ['k6','k7','k8','k30'])assert.equal(byId.get(k)?.compressed,false,k);
 assert.ok(out.compressedCount>=2);
 assert.ok(out.estimate<=opts.budget);
 assert.match(out.content,/原文摘录/);
 assert.equal(JSON.stringify(rows),original);
 const archive=hybrid(rows,[],'海边旧约',{...opts,mode:'archive',docs:undefined,scores:undefined});
 assert.equal(archive.compressedCount,0);
});
test('long single-sentence excerpt keeps matching evidence with bounded output',()=>{
 const line='无关叙事'.repeat(25000)+'关键怀表线索'+'普通描写'.repeat(25000);
 const part=excerpt(line,'关键怀表线索',100);
 assert.match(part,/关键怀表线索/);
 assert.ok(cost(part)<=100);
});
test('importance index over ten thousand floors keeps repeated observations unweighted',()=>{
 const ledger={},rows={};
 for(let i=0;i<10000;i++){
   const k='k'+i;ledger[k]=at(i,'关系',{名称:'长期关系',状态:i<5000?'朋友':'恋人'});
   rows[k]=summary(i);
 }
 const index=createImportanceIndex(rows,buildTraces(ledger),ledger,['关系']);
 assert.equal(index.size,2);
 assert.equal(summaryImportance('k5000',{},index).level,'high');
 assert.equal(summaryImportance('k9999',{},index).level,'normal');
});
