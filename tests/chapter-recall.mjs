import test from 'node:test';
import assert from 'node:assert/strict';
import {chapters,chapterGroups,chapterSize} from '../layers.js';
import {buildDocs,hybrid,cost} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
const rows=Object.fromEntries(Array.from({length:48},(_,i)=>['k'+i,{sourceMessage:i,title:'剧情'+i,content:'记录'+i+'。'+(i<12?'旧日海边约定。':'其他事情。').repeat(70)}]));
const meta=Object.fromEntries(Object.keys(rows).map(k=>[k,{chapter:'冬日篇'}]));
test('named chapters remain bounded, with identical ids in both retrieval paths',()=>{
 const options={layers:true,meta,mode:'archive'};
 const normal=buildDocs(rows,[],options).filter(d=>d.kind==='chapter');
 const corpus=createDocumentCorpus(rows,[],options);
 const sharded=[...corpus.documents()].filter(d=>d.kind==='chapter');
 assert.deepEqual(normal,sharded);
 assert.equal(normal.length,3);
 assert.ok(normal.every(d=>d.sources.length===chapterSize && d.search.includes('冬日篇')));
 assert.deepEqual(corpus.resolve(normal[0].id),normal[0]);
 assert.match(corpus.resolve('s:k0').search,/冬日篇/);
 assert.equal(chapterGroups(rows,meta,0).length,4);
});
test('chapter ids with stale membership are rejected after source deletion or chapter split',()=>{
 const old=chapters(rows,meta)[0];
 const revised={...rows};delete revised.k3;
 const changed=createDocumentCorpus(revised,[],{layers:true,meta});
 assert.equal(changed.resolve(old.id),undefined);
 const split=createDocumentCorpus(rows,[],{layers:true,meta:{...meta,k3:{chapter:'新章'}}});
 assert.equal(split.resolve(old.id),undefined);
 assert.equal(createDocumentCorpus(rows,[],{layers:false,meta}).resolve(old.id),undefined);
});
test('chapter evidence is source-linked, bounded and does not duplicate summary injection',()=>{
 const docs=buildDocs(rows,[],{layers:true,meta,mode:'archive'});
 const chapter=docs.find(d=>d.kind==='chapter');
 const scores=docs.map(d=> d.id===chapter.id?100:d.kind==='summary'&&Number(d.key.slice(1))<12?1:0);
 const out=hybrid(rows,[],'海边约定',{docs,scores,layers:true,meta,mode:'archive',budget:3500});
 const evidence=out.details.filter(d=>d.reason==='章节索引');
 assert.ok(evidence.length);
 assert.ok(out.estimate<=3500);
 assert.match(out.content,/章节回顾（原文摘录）/);
 const sources=evidence.flatMap(d=>d.sources);
 assert.equal(new Set(sources).size,sources.length);
 assert.ok(sources.length<=3);
 for(const k of sources){
   assert.ok(!out.summaries.includes(k));
   assert.match(out.content,new RegExp('楼层 '+rows[k].sourceMessage+'｜'));
 }
 assert.ok(cost(out.content)<=3500);
});
test('chapter groups scale to long chats without modifying original source records',()=>{
 const large=Object.fromEntries(Array.from({length:10000},(_,i)=>['r'+i,{sourceMessage:i,title:'事件',content:'原始记录'}]));
 const before=JSON.stringify(large);
 const groups=chapterGroups(large,{},12);
 assert.equal(groups.flatMap(g=>g.keys).length,9988);
 assert.ok(groups.every(g=>g.keys.length<=12));
 assert.equal(JSON.stringify(large),before);
});
test('large chapter projection stays below worker block limit while full summaries retain tail and middle evidence',async()=>{
 const {RETRIEVAL_BLOCK_CHARS,documentBlocks,projectionSize}=await import('../retrieval-blocks.js');
 const huge=Object.fromEntries(Array.from({length:24},(_,i)=>['z'+i,{sourceMessage:i,title:'卷'+i,content:'开头'.repeat(1800)+'远期独特线索'+ '中间'.repeat(1800)+'尾部秘密'}]));
 const original=huge.z0.content;
 const corpus=createDocumentCorpus(huge,[],{layers:true,mode:'archive'});
 const chapter=[...corpus.documents()].find(x=>x.kind==='chapter');
 assert.ok(projectionSize(chapter)<RETRIEVAL_BLOCK_CHARS);
 assert.ok(chapter.search.length<24576);
 for await(const block of documentBlocks(corpus.documents(),()=>{}))assert.ok(block.every(doc=>projectionSize(doc)<=RETRIEVAL_BLOCK_CHARS));
 assert.match(corpus.resolve('s:z0').search,/远期独特线索/);
 assert.match(corpus.resolve('s:z0').search,/尾部秘密/);
 assert.equal(huge.z0.content,original);
});
