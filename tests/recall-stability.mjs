import test from 'node:test';
import assert from 'node:assert/strict';
import {hybrid,summaryEventKey,summaryProjection,relationshipHistory,entityProjection,createEntityDocCache,cost} from '../hybrid.js';
import {createDocumentCorpus} from '../memory-documents.js';
import {searchMemory} from '../recall-search.js';
function summary(floor,content,title='剧情摘要 '+floor,time='2026年12月22日'){
 return {sourceMessage:floor,storyTime:time,title,content};
}
test('same dated numbered summaries deduplicate without collapsing undated recurrences',()=>{
 const body='这是一段足够长的重复剧情摘要。两人约定冬天一起去海边。';
 const a=summaryProjection('a',summary(1,body)),b=summaryProjection('b',summary(2,body));
 assert.equal(summaryEventKey(a),summaryEventKey(b));
 assert.equal(summaryEventKey({...a,storyTime:'时间未确认'}),null);
 const rows={a:summary(1,body),b:summary(2,body)};
 const out=hybrid(rows,[],'海边',{budget:2000,categories:[],mode:'archive'});
 assert.equal(out.summaries.length,1);
 assert.ok(out.estimate<=2000);
});
test('old and new summaries are presented in floor order under the budget',()=>{
 const rows={a:summary(1,'旧事'),b:summary(5,'后来'),c:summary(8,'现状')};
 const result=hybrid(rows,[],'现状',{mode:'archive',budget:500,categories:[]});
 assert.ok(result.content.indexOf('楼层 1｜')<result.content.indexOf('楼层 8｜'));
 assert.deepEqual(result.summaries,['a','b','c']);
 assert.ok(cost(result.content)<=500);
});
test('relationship history keeps distinct changes with explicit historical framing',()=>{
 const state=(floor,status,current=true)=>({floor,current,frame:current?'当前':'回忆',changes:{状态:status}});
 const row={id:'r',kind:'关系',title:'两人',fields:{状态:'和好'},relationshipTimeline:[
 state(1,'相识'),state(5,'分开'),state(8,'分开'),state(9,'分开'),state(12,'相识',false),state(14,'和好')
 ],history:['irrelevant']};
 const history=relationshipHistory(row,3);
 assert.match(history[0],/9楼.*分开/);
 assert.match(history[1],/12楼.*回忆.*相识/);
 assert.match(history[2],/14楼.*和好/);
 const cache=createEntityDocCache();
 assert.match(cache.get(row,3).line,/历史变化（非当前状态）/);
 assert.match(entityProjection(row,3).currentLine,/和好/);
 const changed={...row,relationshipTimeline:[...row.relationshipTimeline,state(16,'告别')]};
 assert.match(cache.get(changed,3).line,/16楼.*告别/);
});
test('large corpus gives protected candidates space ahead of saturated ranks',()=>{
 const rows=Object.fromEntries(Array.from({length:10000},(_,i)=>['k'+i,summary(i,'故事'.repeat(800))]));
 const entities=[{id:'person',kind:'人物',title:'池骋',fields:{状态:'在家'}},{id:'thread',kind:'伏笔',title:'旧约',fields:{状态:'未解决',人物:['池骋']}}];
 const corpus=createDocumentCorpus(rows,entities,{mode:'smart',categories:['人物','伏笔'],meta:{k8:{star:true}}});
 const ranks=new Map(Array.from({length:192},(_,i)=>['s:k'+(i+100),1]));
 const result=corpus.candidates(ranks,{query:'池骋 旧约'}, {},'s:k1');
 const ids=new Set(result.map(d=>d.id));
 for(const id of ['s:k1','s:k8','e:person','e:thread','s:k9999','s:k100'])assert.ok(ids.has(id),id);
 assert.ok(result.length<=512);
 assert.ok(result.reduce((n,d)=>n+d.search.length+d.line.length,0)<=512*1024);
});
test('a recent-only hit does not suppress a historical context pass',async()=>{
 const docs=[{id:'recent',kind:'summary',recent:true,search:'池骋约定海边'},{id:'old',kind:'summary',search:'以前池骋约定海边'}];
 const primary='池骋约定海边的事情是什么',expanded=primary+' 以前冬天的约定';
 let calls=0;
 const result=await searchMemory(docs,{primary,expanded,short:false,directNames:['池骋'],hints:['池骋']},async()=>++calls===1?[3,0]:[1,4]);
 assert.equal(calls,2);
 assert.equal(result.stage,'expanded');
 assert.ok(result.scores[1]>0);
});
