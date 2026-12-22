import test from 'node:test';
import assert from 'node:assert/strict';
import {planHybridBudget,hybridBudget,hybrid,cost} from '../hybrid.js';
test('fixed budget setting unchanged, adaptive uses evidence and stays under requested ceiling',()=>{
 assert.equal(hybridBudget(3000,'query',false,{anchor:'s:a',confidence:'strong'}),3000);
 assert.equal(planHybridBudget(3000,'query',true,{anchor:'s:a',confidence:'strong'}).budget,3000);
 assert.equal(planHybridBudget(3000,'query',true,{anchor:'s:a',confidence:'limited'}).budget,2700);
 assert.equal(planHybridBudget(3000,'query',true,{stage:'deep',mode:'deep'}).budget,2850);
 assert.equal(planHybridBudget(3000,'query',true,{stage:'none'}).budget,1500);
 assert.equal(planHybridBudget(3000,'query',true,{cue:true}).budget,2550);
 assert.equal(planHybridBudget(200,'超长问题'.repeat(1000),true).budget,200);
 assert.equal(planHybridBudget(-5,'q',true).budget,0);
 assert.equal(planHybridBudget(NaN,'q',true).budget,0);
});
test('remote historical anchor and recent context fit a bounded prompt',()=>{
 const rows=Object.fromEntries(Array.from({length:30},(_,i)=>['k'+i,{sourceMessage:i,title:'剧情'+i,content:i===0?'海边的旧约，答应归还钥匙。':'新的日常'+i}]));
 const budget=planHybridBudget(500,'归还钥匙',true,{anchor:'s:k0',confidence:'strong'}).budget;
 const result=hybrid(rows,[],'归还钥匙',{budget,mode:'archive',recallAnchor:'s:k0'});
 assert.ok(result.summaries.includes('k0'));
 assert.ok(cost(result.content)<=budget);
});
