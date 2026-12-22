import test from 'node:test';
import assert from 'node:assert/strict';
import {extractSummary,summaryTitle,stripTheater,authoritativePayloads,visibleStory} from '../legacy-content.js';
import {storyTimeLabel,parseStoryDate,dateKey} from '../story-calendar.js';
import {sceneQuery} from '../scene.js';
import {table,buildTraces,buildKnowledge} from '../traces.js';
import {createPresetGate,presetCompatibility} from '../preset.js';
import {locateHistory} from '../history-recall.js';

const canon='<摩羯纪要>\n<时间>2026年12月22日 18:00—19:00</时间>\n<标题>归还钥匙</标题>\n<摘要>林川归还钥匙。</摘要>\n</摩羯纪要>';
test('V7 nested summary keeps original contents, reads title and explicit time range',()=>{
 const content=extractSummary('正文'+canon);
 assert.match(content,/<摘要>林川归还钥匙。<\/摘要>/);
 assert.equal(summaryTitle(content),'归还钥匙');
 assert.match(storyTimeLabel(content),/2026年12月22日.*18:00.*19:00/);
 assert.equal(dateKey(parseStoryDate(content,{summary:true}).start),20261222);
 assert.equal(summaryTitle('标题：普通摘要\n时间：2026年12月22日'),'普通摘要');
 assert.equal(storyTimeLabel('<时间>架空纪年七年</时间>\n<标题>重逢</标题>'),'架空纪年七年');
 const result=locateHistory({'1:a':{sourceMessage:1,content}},'2026年12月22日');
 assert.ok(result.ids.includes('s:1:a'));
});
test('textual noncanon cannot inject fake summary, table or BGM; unclosed block ignores tail',()=>{
 const actual='<table>{"物品":[{"名称":"钥匙","持有者":"林川"}]}</table>';
 const fake='<万象剧场 主题="假设"><摩羯纪要>伪造摘要</摩羯纪要><table>{"事件":[{"名称":"假事件"}]}</table><bgm>Fake - Fake</bgm></万象剧场>';
 const chapter='<摩羯章节 序="1"><table>{"事件":[{"名称":"假章节"}]}</table></摩羯章节>';
 const body='他归还钥匙。'+canon+actual+fake+chapter+'<bgm>Real - Artist</bgm>';
 assert.equal(extractSummary(body),extractSummary(canon));
 assert.deepEqual(table(body),table(actual));
 assert.ok(!stripTheater(body).includes('Fake'));
 assert.equal(stripTheater('正文<摩羯番外 标题="测试">未闭合'+actual),'正文');
});
test('theater, chapter, status and thinking do not contaminate scene cue',()=>{
 const chat=[{mes:'林川归还钥匙。<万象剧场>火星旅行</万象剧场><摩羯章节>虚构章节</摩羯章节><状态栏>地名</状态栏><thinking>虚构思路</thinking>'},{mes:'继续',is_user:true}];
 const scene=sceneQuery(chat,[]);
 assert.match(scene.query,/林川归还钥匙/);
 for(const word of ['火星旅行','虚构章节','地名','虚构思路'])assert.ok(!scene.query.includes(word));
});
test('V7 gate disables native outputs and duplicate built-ins temporarily; preserves user-disabled entries',()=>{
 const custom=['affc33cd-912c-4a20-b2d9-b26ee96991ec','80840b94-33a6-4d52-a1c3-e79a86525086','74970cd4-fba9-5bcf-8032-254790c81813','capricorn-v7-structured-ledger-v1','d532febb-8a33-4eb5-86f7-0d270d3f71c1'];
 const built=['cap-output-summary-v1','cap-output-table-v1','cap-output-bgm-v1'];
 const order=[...custom,...built,'unrelated'].map(identifier=>({identifier,enabled:true}));
 order[2].enabled=false;
 const settings={prompt_order:[{order},{order:structuredClone(order)}]};
 const baseline=structuredClone(settings);
 const gate=createPresetGate();
 assert.equal(presetCompatibility(settings).duplicates.length,3);
 gate.apply(settings,{memory:true,music:true});for(const g of settings.prompt_order)assert.ok(g.order.filter(x=>built.includes(x.identifier)).every(x=>!x.enabled));
 gate.apply(settings,{memory:false,music:false});for(const g of settings.prompt_order)assert.deepEqual(g.order.filter(x=>x.enabled).map(x=>x.identifier),['unrelated']);
 gate.restore();assert.deepEqual(settings,baseline);
 const v70={prompt_order:order.filter(x=>x.identifier!==custom[3])};
 gate.apply(v70,{memory:true,music:true});assert.equal(v70.prompt_order.find(x=>x.identifier===built[1]).enabled,true);gate.restore();
});
test('V7 structured increments activate public entities and isolate cognition',()=>{
 const value=table('<table>{"时间":"2026年12月22日 18:00","事件":[{"名称":"归还钥匙","事件阶段":"已发生","人物":["林川"]}],"伏笔":[{"名称":"调查","类型":"NPC目标","目标人物":"林川","状态":"进行中"}],"认知":[{"名称":"秘密","客观事实":"密信藏在盒中","公开":false,"知情者":["林川"]}]}</table>');
 const rows={'1:a':{floor:1,value}};
 assert.equal(buildTraces(rows).length,2);
 assert.equal(buildKnowledge(rows)[0].public,false);
});

test('machine tags inside reasoning, director drafts, phone messages and Markdown examples are not canon',()=>{
 const fake='<摩羯纪要><时间>2000年1月1日</时间><标题>假历史</标题><摘要>假</摘要></摩羯纪要><table>{"事件":[{"名称":"假"}]}</table><bgm>Fake - Artist</bgm>';
 const actual='<table>{"事件":[{"名称":"归还"}]}</table>';
 for(const wrap of [
   s=>'<thinking>'+s+'</thinking>',s=>'<director>'+s+'</director>',
   s=>'<image_think>'+s+'</image_think>',s=>'<chat owner="甲"><me>'+s+'</me></chat>',
   s=>'\n```xml\n'+s+'\n```\n',s=>'`'+s+'`',
 ]){
  const text=canon+actual+'<bgm>Real - Artist</bgm>'+wrap(fake);
  assert.equal(extractSummary(text),extractSummary(canon));
  assert.deepEqual(table(text),table(actual));
  assert.deepEqual(authoritativePayloads(text,['bgm']),['Real - Artist']);
 }
});
test('nested noncanon, quoted attributes and truncated tails remain isolated',()=>{
 const fake='<table>{"事件":[{"名称":"假"}]}</table><bgm>Fake - Artist</bgm>';
 const trueTable='<table>{"事件":[{"名称":"真"}]}</table>';
 const message='<万象剧场 标题="甲 > 乙"><万象剧场>'+fake+'</万象剧场>'+fake+'</万象剧场>'+canon+trueTable;
 assert.equal(extractSummary(message),extractSummary(canon));
 assert.deepEqual(table(message),table(trueTable));
 assert.deepEqual(table(trueTable+'<thinking>'+fake),table(trueTable));
 assert.equal(extractSummary(canon+'<摩羯纪要>不完整'),extractSummary(canon));
 assert.deepEqual(authoritativePayloads(message,['bgm']),[]);
 assert.equal(visibleStory('正文'+trueTable+'<table>未完'),'正文');
});
test('JSON literal closing tags and nested sample markup are not separate evidence',()=>{
 const payload={事件:[{名称:'标签测试',内容:'字面 </table> 和 <bgm>Fake - Artist</bgm> 与 <摩羯纪要>假</摩羯纪要>'}]};
 const text='<table>'+JSON.stringify(payload)+'</table><bgm>Real - Artist</bgm>';
 assert.deepEqual(table(text),payload);
 assert.equal(extractSummary(text),null);
 assert.deepEqual(authoritativePayloads(text,['bgm']),['Real - Artist']);
 assert.equal(table('<summary>标签例子 <table>{}</table></summary>'),null);
 assert.equal(table('<table>{}</table><table>INVALID</table>'),null);
 assert.deepEqual(table('<table>```json\n{}\n```</table>'),{});
});
test('custom summary tag and markers remain compatible; no invented date or title',()=>{
 assert.equal(extractSummary('<记忆>正文</记忆>',{start:'<记忆>',end:'</记忆>'}),'正文');
 assert.equal(extractSummary('[开始]正文[结束]',{start:'[开始]',end:'[结束]'}),'正文');
 assert.equal(extractSummary('<thinking>[开始]伪造[结束]</thinking>',{start:'[开始]',end:'[结束]'}),null);
 assert.equal(summaryTitle('<标题>未定日期</标题><摘要>正文</摘要>'),'未定日期');
});
test('preset diagnostics only report duplicate native modules within one active ordering group',()=>{
 const custom='capricorn-v7-structured-ledger-v1',native='cap-output-table-v1';
 const order1=[{identifier:custom,enabled:true}],order2=[{identifier:native,enabled:true}];
 const settings={prompt_order:[{order:order1},{order:order2}]};
 assert.deepEqual(presetCompatibility(settings).duplicates,[]);
 assert.equal(presetCompatibility(settings).groups.length,2);
 const gate=createPresetGate();gate.apply(settings,{memory:true,music:true});
 assert.ok(order1[0].enabled&&order2[0].enabled);gate.restore();
 order2.push({identifier:custom,enabled:true});
 assert.deepEqual(presetCompatibility(settings).groups.map(g=>g.duplicates),[[],[native]]);
 gate.apply(settings,{memory:true,music:true});
 assert.equal(order2[0].enabled,false);assert.equal(order1[0].enabled,true);
 gate.restore();assert.ok(order2[0].enabled);
});
test('mixed nested regions and ledger literals cannot close an enclosing thought or leak private summary data',()=>{
 const fake='<table>'+JSON.stringify({认知:[{名称:'测试',客观事实:'</thinking> 私密'}]})+'</table>';
 const thought='<thinking>'+fake+'<bgm>Fake - Artist</bgm></thinking>';
 assert.deepEqual(authoritativePayloads(thought+canon+'<bgm>Real - Artist</bgm>',['bgm']),['Real - Artist']);
 assert.equal(extractSummary('<summary>含私密嵌套'+fake+'</summary>'),null);
 assert.equal(extractSummary(thought+canon),extractSummary(canon));
});
