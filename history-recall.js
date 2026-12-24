import {legacySummaryTime} from './legacy-content.js?v=4.8.10';
import {parseStoryDate,dateKey} from './story-calendar.js?v=4.8.10';

// Explicit locators only, from the latest user message. Never infer a year
// from the current device clock or from assistant-written scene context.
export function historyReferences(query,limit=4){
  const text=String(query??'').normalize('NFKC');
  const pattern=/第\s*(\d{1,7})\s*楼|楼层\s*[:：]?\s*(\d{1,7})(?!\d)|(?<!\d)(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]|\d{4}-\d{1,2}-\d{1,2}(?!\d)|\d{4}\/\d{1,2}\/\d{1,2}(?!\d))/gu;
  const refs=[],seen=new Set();
  for(const match of text.matchAll(pattern)){
    const floor=match[1]??match[2];
    let kind,value;
    if(floor!==undefined){kind='floor';value=Number(floor);}
    else {kind='date';value=dateKey(parseStoryDate(match[3])?.start);if(value===null)continue;}
    const key=kind+':'+value;
    if(seen.has(key))continue;
    seen.add(key);refs.push({kind,value});
    if(refs.length>=limit)break;
  }
  return refs;
}

// Only supplied active canonical rows may match. A date is an endpoint
// reference, not evidence of every event across a date range. Keep counts
// without collecting the full corpus or sorting all matching records.
export function locateHistory(rows,query,{limit=4}={}){
  const refs=historyReferences(query,limit);
  if(!refs.length)return {ids:[],requested:0,matched:0,omitted:0,missing:0};
  const floors=new Map(),dates=new Map();
  for(const ref of refs)(ref.kind==='floor'?floors:dates).set(ref.value,{...ref,count:0,first:null,last:null});
  function record(group,key,row){
    if(!group||!Number.isSafeInteger(row.sourceMessage)||row.sourceMessage<0)return;
    const item={id:'s:'+key,floor:row.sourceMessage};
    group.count++;
    if(!group.first||item.floor<group.first.floor)group.first=item;
    if(!group.last||item.floor>group.last.floor)group.last=item;
  }
  for(const [key,row] of Object.entries(rows||{})){
    if(!row||typeof row.content!=='string'||!row.content.trim())continue;
    record(floors.get(row.sourceMessage),key,row);
    if(!dates.size)continue;
    const parsed=parseStoryDate(row.storyTime||legacySummaryTime(row.content));
    for(const date of new Set([dateKey(parsed?.start),dateKey(parsed?.end)].filter(v=>v!==null)))
      record(dates.get(date),key,row);
  }
  const groups=refs.map(ref=>(ref.kind==='floor'?floors:dates).get(ref.value));
  const selected=new Set();
  const usable=group=>group.kind==='floor'?group.count===1:group.count>0;
  // One per reference before allocating second date endpoint slots.
  for(const group of groups)if(usable(group)&&selected.size<limit)selected.add(group.first.id);
  for(const group of groups)if(group.kind==='date'&&usable(group)&&selected.size<limit)selected.add(group.last.id);
  const matched=groups.filter(usable).length;
  const omitted=groups.reduce((sum,group)=>sum+(usable(group)?Math.max(0,group.count-Number(selected.has(group.first.id))-Number(group.last.id!==group.first.id&&selected.has(group.last.id))):0),0);
  return {ids:[...selected],requested:refs.length,matched,omitted,missing:refs.length-matched};
}
