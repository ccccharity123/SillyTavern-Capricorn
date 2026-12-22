// Source-backed current-world facts for explicitly named public dossiers.
// No inference from prose, aliases, plans or implicit chronology.
import {traceContributions,isRestricted} from './traces.js?v=4.8.0-rc.22';
import {auditContinuity} from './continuity.js?v=4.8.0-rc.22';
import {causalSeeds} from './causal-recall.js?v=4.8.0-rc.21';
import {explicitEventPhase,eventPhase,phaseLabel} from './event-phase.js?v=4.8.0-rc.20';
import {hasOwn} from './compat.js';
const fieldSets={
  人物:['存活状态','所在地','状态','身份'],
  关系:['状态','类型'],
  物品:['持有者','所有者','归属'],
  事件:['事件阶段'],
};
const norm=v=>typeof v==='string'?v.trim().normalize('NFKC').toLowerCase():'';
const short=v=>typeof v==='string'&&v.trim().length>0&&v.length<=100&&!/[p{Cc}p{Cf}]/u.test(v);
const known=v=>short(v)&&!/^(未知|不详|未明确|未确认|待确认|不确定|暂无|无记录|[?？—-]+)$/u.test(norm(v));
function active(row,sourceRows){
  return row?.auto===true&&short(row.title)&&typeof row.id==='string'&&Array.isArray(row.sources)&&row.sources.length>0&&
    row.sources.every(key=>hasOwn(sourceRows,key)&&Number.isSafeInteger(sourceRows[key]?.floor)&&sourceRows[key].floor>=0);
}
function evidence(row,sourceRows){
  const keys=row.sources.slice(-128);
  // Every represented field must have a matching current explicit assignment.
  // Do not report an older assignment if the latest one is unknown or disputed.
  const latest=new Map();
  for(const key of keys){
    for(const c of traceContributions(key,sourceRows[key])){
      if(c.id!==row.id||!c.current)continue;
      if(isRestricted(c.row)){latest.clear();continue;}
      for(const field of fieldSets[row.kind]){
        if(!hasOwn(c.row,field)||typeof c.row[field]!=='string'||!c.row[field].trim())continue;
        latest.set(field,{value:c.row[field],source:key,floor:c.floor});
      }
    }
  }
  const conflicts=new Set(auditContinuity([row],sourceRows,{sourceKeys:keys,limit:20}).issues.map(x=>x.field));
  if(row.kind==='事件'){
    const phase=eventPhase(row),key=row.eventPhaseSource;
    if(!phase||!row.sources.includes(key)||sourceRows[key]?.floor!==row.eventPhaseFloor)return null;
    const own=[...traceContributions(key,sourceRows[key])].filter(c=>c.id===row.id&&c.current&&!isRestricted(c.row)&&explicitEventPhase(c.row));
    const assertion=own[own.length-1];
    if(!assertion||explicitEventPhase(assertion.row)!==row.eventPhase)return null;
    if(conflicts.has('事件阶段')||row.eventPhaseConflict)return null;
    const label=phaseLabel[phase];
    const line='事件｜'+row.title+'：'+label+'（第 '+row.eventPhaseFloor+' 楼；不据计划或日期自动推进）';
    return {id:row.id,line,sources:[key]};
  }
  const points=[];
  for(const field of fieldSets[row.kind]){
    const item=latest.get(field);
    if(!item||!known(item.value)||norm(item.value)!==norm(row.fields?.[field])||conflicts.has(field))continue;
    points.push({field,...item});
    if(points.length===3)break;
  }
  if(!points.length)return null;
  const line=row.kind+'｜'+row.title+'：'+points.map(p=>p.field+'：'+p.value.trim()+'（第 '+p.floor+' 楼）').join('；');
  return {id:row.id,line,sources:[...new Set(points.map(p=>p.source))]};
}
function graph(entities,sourceRows,categories){
  const names=new Map(),rows=new Map(),allowed=new Set(categories||[]);
  for(const row of entities||[]){
    if(!active(row,sourceRows))continue;
    const title=norm(row.title);
    if(title.length<2)continue;
    names.set(title,names.has(title)?null:row);
    if(allowed.has(row.kind)&&hasOwn(fieldSets,row.kind))rows.set(row.id,row);
  }
  return {names,rows};
}
export function planWorldState(entities,sourceRows,categories,query){
  if(!sourceRows||!query)return [];
  const result=[];
  for(const row of causalSeeds(graph(entities,sourceRows,categories),query).slice(0,3)){
    const item=evidence(row,sourceRows);
    if(item)result.push(item);
  }
  return result;
}
export function worldEvidenceActive(entities,sourceRows,categories,item){
  const {names,rows}=graph(entities,sourceRows,categories);
  const row=rows.get(item.id);
  if(!row||names.get(norm(row.title))!==row)return false;
  const current=evidence(row,sourceRows);
  return current?.line===item.line&&JSON.stringify(current.sources)===JSON.stringify(item.sources);
}
