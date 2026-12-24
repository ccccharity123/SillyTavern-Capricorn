import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {memoryOverview} from '../memory-settings-view.js';
import {managementSections,memoryManagementCopy} from '../ui-memory-dock.js';
const cfg={summaryMode:'enhanced',vectorEnabled:true,vectorMigration:true,vectorUrl:'https://example.invalid/v1/embeddings',vectorModel:'model'};
const p={done:6,total:6,status:'本轮完成',busy:false,paused:false};
test('completed history uses a positive readable state without unnecessary action buttons',()=>{
 const m=memoryOverview(cfg,p,'可用','enhanced');
 assert.equal(m.title,'历史记忆已补全');assert.equal(m.action,null);assert.equal(m.done,6);assert.equal(m.total,6);
});
test('local and automatic profiles never claim remote history processing while local',()=>{
 assert.equal(memoryOverview({...cfg,summaryMode:'local'},p,'可用','local').title,'本地记忆');
 assert.equal(memoryOverview({...cfg,summaryMode:'auto'},p,'可用','local').title,'智能自动 · 本地运行');
});
test('paused, failed, waiting and running display only the relevant action',()=>{
 assert.equal(memoryOverview(cfg,{...p,paused:true},'可用','enhanced').action,'resume');
 assert.equal(memoryOverview(cfg,p,'认证失败（HTTP 401）','enhanced').action,'resume');
 assert.equal(memoryOverview(cfg,{...p,status:'等待下一批',done:1},'可用','enhanced').action,'pause');
 assert.equal(memoryOverview(cfg,{...p,status:'构建历史索引',busy:true,done:1},'可用','enhanced').title,'正在整理历史记忆');
});
test('unconfigured or disabled states do not falsely show progress',()=>{
 assert.equal(memoryOverview({...cfg,vectorUrl:''},p,'未配置','enhanced').showProgress,false);
 assert.equal(memoryOverview({...cfg,vectorMigration:false},p,'可用','enhanced').action,null);
 assert.equal(memoryOverview({...cfg,vectorEnabled:false},p,'未配置','enhanced').showProgress,false);
});
test('visible menu actions have clear descriptions and existing route IDs',()=>{
 for(const [id] of managementSections.flatMap(x=>x.entries).filter(([id])=>!['scan','stages'].includes(id))) {
  assert.equal(memoryManagementCopy[id].length,2);
  assert.ok(memoryManagementCopy[id].every(x=>x.length>3));
 }
 const s=readFileSync(new URL('../memory.js',import.meta.url),'utf8');
 for(const text of ['记忆方式','向量记忆服务','进阶记忆设置','最近一次记忆召回','运行技术详情'])assert.ok(s.includes(text));
 assert.ok(s.includes('el.replaceChildren(card,basic.node,vectorSettings.node,historySettings.node,recall.node,raw.node)'));
 assert.ok(s.includes("probe.addEventListener('click',()=>{faults.node.open=true;})"));
});
