import test from 'node:test';
import assert from 'node:assert/strict';
import {buildKnowledge,createKnowledgeAccumulator} from '../traces.js';
import {knowledgeFacets,knowledgeEvidence,knowledgeEvidenceActive} from '../weave.js';
import {recallViewpoint,recallPublicKnowledge,speakerIdentity} from '../viewpoint.js';
import {hybrid,cost} from '../hybrid.js';
const row=(floor,patch,frame='当前')=>({floor,value:{叙事时态:frame,认知:[{名称:'钥匙藏处',...patch}]}});
const a=row(1,{客观事实:'钥匙藏在阁楼',知情者:['甲'],人物认知:[{人物:'甲',主题:'钥匙藏处',看法:'怀疑是花园',认知性质:'误解'},{人物:'乙',看法:'客厅的传闻',认知性质:'传闻'}]});
const b=row(2,{新增知情者:['丙'],公开:true});
const ledger=rows=>({rows,knowledge:buildKnowledge(rows)});
test('same topic presents factual access and belief independently; verdict never enters character prompt',()=>{
 const l=ledger({a,b});
 const result=recallViewpoint(l,'甲','钥匙藏处',500);
 assert.match(result.content,/阁楼/);
 assert.match(result.content,/花园/);
 assert.doesNotMatch(result.content,/误解|客厅/);
 assert.deepEqual(result.evidence.map(x=>x.facet).sort(),['belief','known']);
 assert.equal(result.selected.length,1);
 assert.equal(knowledgeFacets(l,'甲')[0].nature,'误解');
 assert.match(recallPublicKnowledge(l,'钥匙藏处',500).content,/阁楼/);
 assert.doesNotMatch(recallPublicKnowledge(l,'钥匙藏处',500).content,/花园|客厅/);
 assert.doesNotMatch(JSON.stringify(knowledgeFacets(l,'乙')),/阁楼|钥匙藏处|花园|传闻.*传闻/);
});
test('fact and authorization must both remain active, and re-roll replays revocation',()=>{
 const l=ledger({a,b});
 const publicEvidence=knowledgeEvidence(knowledgeFacets(l)[0]);
 const grant=knowledgeEvidence(knowledgeFacets(l,'丙')[0]);
 assert.deepEqual(publicEvidence.sourceKeys,['b','a']);
 assert.deepEqual(grant.sourceKeys,['b','a']);
 assert.equal(knowledgeEvidenceActive(l,grant),true);
 assert.equal(knowledgeEvidenceActive({...l,rows:{b}},grant),false);
 assert.equal(knowledgeEvidenceActive({...l,rows:{a}},publicEvidence),false);
 const c=row(3,{公开:false,移除知情者:['丙']});
 const acc=createKnowledgeAccumulator();const rows={a,b,c};
 let knowledge=acc.build(rows);
 assert.equal(knowledgeEvidenceActive({rows,knowledge},grant),false);
 assert.equal(knowledgeEvidenceActive({rows,knowledge},publicEvidence),false);
 delete rows.c;knowledge=acc.update([['c',null]]);
 assert.deepEqual(knowledge,buildKnowledge(rows));
 assert.equal(knowledgeEvidenceActive({rows,knowledge},grant),true);
 const replacement=row(3,{客观事实:'钥匙已转移到书房'});
 assert.equal(knowledgeEvidenceActive(ledger({a,b,c:replacement}),grant),false);
 assert.match(recallViewpoint(ledger({a,b,c:replacement}),'甲','钥匙藏处',500).content,/花园/);
 assert.doesNotMatch(recallViewpoint(ledger({a,b,c:replacement}),'甲','钥匙藏处',500).content,/阁楼|书房/);
});
test('nature is constrained and does not carry a stale verdict across changed views',()=>{
 const l=ledger({a,b,c:row(3,{认知变更:[{人物:'甲',看法:'钥匙在河边',认知性质:'unknown'}]})});
 assert.equal(knowledgeFacets(l,'甲')[0].nature,'看法');
 assert.doesNotMatch(recallViewpoint(l,'甲','钥匙藏处',500).content,/unknown|花园/);
});
test('same-name card versions have separate speaker identities; ambiguous missing card and group fail closed',()=>{
 const characters=[{name:'甲',avatar:'one.png'},{name:'甲',avatar:'two.png'}];
 const ctx={characters,characterId:0,name2:'甲',groupId:false};
 const one=speakerIdentity(ctx),two=speakerIdentity({...ctx,characterId:1});
 assert.equal(one.name,two.name);assert.notEqual(one.key,two.key);
 assert.equal(speakerIdentity({...ctx,characterId:2}),null);
 assert.equal(speakerIdentity({...ctx,groupId:0}),null);
 assert.equal(speakerIdentity({...ctx,characters:[{name:'甲'},{name:'甲'}]}),null);
 const l=ledger({a,b});
 assert.equal(recallViewpoint({...l,entities:[{kind:'人物',title:'甲'},{kind:'人物',title:'甲'}]},'甲','钥匙藏处',500).content,'');
});
test('recall budget is atomic, no public fact without source or without relevance',()=>{
 const l=ledger({a,b});
 assert.equal(recallPublicKnowledge(l,'钥匙藏处',1).content,'');
 assert.equal(recallPublicKnowledge(l,'今天下雨',500).content,'');
 assert.equal(recallPublicKnowledge({...l,rows:{a}},'钥匙藏处',500).content,'');
 for(let budget=0;budget<500;budget+=13){
   for(const r of [recallPublicKnowledge(l,'钥匙藏处',budget),recallViewpoint(l,'甲','钥匙藏处',budget)]){
     assert.ok(cost(r.content)<=budget);assert.equal(r.evidence.length>0,!!r.content);
   }
 }
});
test('vector rank only receives ordinary docs even if a stale knowledge document reaches hybrid',()=>{
 const docs=[{id:'e:knowledge:1:0',key:'knowledge:1:0',kind:'entity',search:'钥匙藏处',line:'钥匙藏处：秘密',names:['钥匙藏处'],pin:true},{id:'e:normal',key:'normal',kind:'entity',search:'钥匙藏处',line:'相关物品',names:['钥匙藏处'],pin:true}];
 let seen;
 hybrid({},[],'钥匙藏处',{docs,scores:[10,1],budget:1000,mode:'smart',vectorRank:rows=>{seen=rows;return new Map();}});
 assert.deepEqual(seen.map(x=>x.id),['e:normal']);
});
test('incremental replay matches full reconstruction over 1500 topics after edits',()=>{
 const rows={};
 for(let i=1;i<=1500;i++)rows['k'+i]={floor:i,value:{认知:[{名称:'主题'+i,客观事实:'事实'+i,知情者:['甲']}]}}; 
 const acc=createKnowledgeAccumulator();acc.build(rows);
 const changes=[];
 for(let i=10;i<=1500;i+=10){const key='k'+i;delete rows[key];changes.push([key,null]);}
 assert.deepEqual(acc.update(changes),buildKnowledge(rows));
});
