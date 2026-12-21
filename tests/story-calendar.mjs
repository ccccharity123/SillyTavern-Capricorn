import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStoryDate,storyTimeLabel,timelineOrder,latestStoryClock,deadlineHint,dateKey} from '../story-calendar.js';
import {memoryBackupSnapshot,mergeMemoryBackup} from '../backup.js';
test('explicit dates, Chinese numerals and leap day, no local-year inference',()=>{
 const d=parseStoryDate('二〇二四年二月二十九日 下午三点');
 assert.equal(dateKey(d.start),20240229);
 assert.equal(d.start.minute,900);
 assert.equal(parseStoryDate('2024年2月29日 下午三点半').start.minute,930);
 assert.equal(parseStoryDate('2024年2月29日 下午3点').start.minute,900);
 assert.equal(parseStoryDate('2023年2月29日'),null);
 assert.equal(parseStoryDate('4月31日'),null);
 assert.equal(parseStoryDate('2月29日').start.year,null);
 assert.equal(parseStoryDate('2月29日',{baseYear:2024}).start.year,2024);
 assert.match(storyTimeLabel('标题：往事\n时间：十月二十六日上午\n地点：家'),/年份待确认.*10月26日/);
 assert.equal(storyTimeLabel('他想起2020年12月31日的事'),null);
});
test('explicit date range handles year rollover and ambiguous endpoints conservatively',()=>{
 const cross=parseStoryDate('2026年12月31日 23:00—2027年1月1日 01:00');
 assert.equal(dateKey(cross.end),20270101);
 assert.equal(cross.end.minute,60);
 const vague=parseStoryDate('2026年12月31日—1月1日');
 assert.equal(vague.end.year,null);
 const overnight=parseStoryDate('2026年12月31日 23:00—01:00');
 assert.match(overnight.label,/结束日期待确认/);
 assert.equal(deadlineHint('2026年12月31日 23:00—01:00',{date:cross.end}),'');
});
test('sort by actual date, then time, with unknown year stable in floor order',()=>{
 const rows=[{floor:1,when:'2026年12月22日 18:00'},{floor:2,when:'12月1日'},{floor:3,when:'2025年1月1日'},{floor:4,when:'2026年12月22日 08:00'},{floor:5,when:'某天'}];
 assert.deepEqual(timelineOrder(rows,true).map(r=>r.floor),[3,4,1,2,5]);
 assert.deepEqual(timelineOrder(rows).map(r=>r.floor),[1,2,3,4,5]);
});
test('deadline uses latest explicit current story date, not flashbacks or system date',()=>{
 const clock=latestStoryClock({a:{floor:1,value:{时间:'1900年1月5日'}},b:{floor:2,value:{时间:'2026年12月22日',叙事时态:'回忆'}},c:{floor:3,value:{时间:'1900年1月6日',叙事时态:'现在'}},d:{floor:4,value:{时间:'1900年1月7日',叙事时态:'未来'}}});
 assert.equal(clock.floor,3);
 assert.equal(deadlineHint('1900年1月5日',clock),'期限已过 · 待核对');
 assert.equal(deadlineHint('1900年1月6日',clock),'到期日 · 待核对');
 assert.equal(deadlineHint('1900年1月7日',clock),'期限未到');
 assert.equal(deadlineHint('1月5日',clock),'');
 assert.equal(deadlineHint('明天',clock),'');
 assert.equal(deadlineHint('1900年1月5日或以后',clock),'');
});
test('deadline metadata preserved by export and import',()=>{
 const row={id:'x',kind:'伏笔',title:'约定',status:'待兑现',plotType:'约定',deadline:'1900年1月4日'};
 const snapshot=memoryBackupSnapshot('chat',{archiveUI:{dossier:[row]}});
 assert.equal(mergeMemoryBackup({},snapshot.data).archiveUI.dossier[0].deadline,row.deadline);
});
