import {hasOwn} from './compat.js';
import {threadStatus} from './thread-status.js?v=4.8.0-rc.21';

// Importance is derived from explicit, surviving public trace evidence.
// Unclassified summaries are never assumed to be unimportant facts.
const meaningful=v=>typeof v==='string'?!!v.trim()&&!/^(?:未知|不详|待确认|未确认|无|暂无)$/u.test(v.trim()):
  Array.isArray(v)&&v.some(x=>typeof x==='string'&&x.trim());
const canonical=v=>Array.isArray(v)?JSON.stringify([...new Set(v.map(x=>String(x).trim().normalize('NFKC')))].sort()):
  String(v??'').trim().normalize('NFKC');
const types=new Set(['事件','关系','伏笔','成长']);

export function createImportanceIndex(rows,entities,sourceRows,categories){
  const index=new Map(),allowed=new Set(categories||[]);
  if(!sourceRows)return index;
  function add(key,score,reason){
    const old=index.get(key);
    if(!old){index.set(key,{score,reasons:[reason]});return;}
    old.score=Math.max(old.score,score);
    if(old.reasons.length<4&&!old.reasons.includes(reason))old.reasons.push(reason);
  }
  for(const row of entities||[]){
    if(row.auto!==true||!types.has(row.kind)||!allowed.has(row.kind)||!Array.isArray(row.sources)||!row.sources.length||
      !row.sources.every(k=>hasOwn(sourceRows,k)&&Number.isSafeInteger(sourceRows[k]?.floor)))continue;
    const sources=new Set(row.sources),prior=new Map();
    const timeline=row.kind==='关系'?row.relationshipTimeline:row.stateTimeline;
    if(!Array.isArray(timeline))continue;
    for(const item of timeline){
      if(!item.current||!sources.has(item.source)||sourceRows[item.source]?.floor!==item.floor)continue;
      if(row.kind==='事件'&&item.eventPhase&&item.eventPhase!=='occurred'){prior.clear();continue;}
      const changes=item.changes||{},diff=new Set(),first=new Set();
      for(const [field,value] of Object.entries(changes)){
        if(!meaningful(value)){
          // Explicit empty arrays clear a link, but don't award importance.
          if(Array.isArray(value)&&!value.length)prior.delete(field);
          continue;
        }
        const next=canonical(value);
        if(!prior.has(field))first.add(field);
        else if(prior.get(field)!==next)diff.add(field);
        prior.set(field,next);
      }
      // Replay state even if its summary was removed; only exact live summaries receive a weight.
      if(!hasOwn(rows,item.source)||rows[item.source].sourceMessage!==item.floor)continue;
      const changed=f=>first.has(f)||diff.has(f);
      if(row.kind==='关系'){
        if(['状态','类型'].some(f=>diff.has(f)))add(item.source,3,'关系状态转折');
        else if(['状态','类型','变化','情感变化'].some(changed))add(item.source,1,'关系变化记录');
      }
      if(row.kind==='伏笔'){
        if(diff.has('状态'))add(item.source,3,'伏笔状态变更');
        else if(first.has('状态')&&threadStatus(changes.状态)==='active')add(item.source,3,'未完成事项起点');
        else if(['约定','期限','目标','阶段'].some(changed))add(item.source,2,'约定或阶段目标');
      }
      if(row.kind==='事件'||row.kind==='成长'){
        const causal=['前因事件','后续事件'].some(changed);
        const outcome=['结果','后果'].some(changed);
        if(causal&&outcome)add(item.source,3,'事件因果及结果记录');
        else if(causal||outcome)add(item.source,2,'事件因果或结果记录');
        if(row.kind==='成长'&&['阶段','目标','状态'].some(f=>diff.has(f)))add(item.source,3,'成长阶段变化');
        else if(row.kind==='成长'&&['阶段','目标','变化','领悟'].some(changed))add(item.source,1,'成长记录');
      }
    }
  }
  return index;
}

export const priorityModes=['auto','high','normal','low'];
export function summaryImportance(key,meta,index){
  const mark=Object.prototype.hasOwnProperty.call(meta||{},key)?meta[key]:undefined;
  if(mark?.star)return {level:'high',reasons:['手动星标'],manual:true};
  if(['high','normal','low'].includes(mark?.priority)){
    return {level:mark.priority,reasons:['手动分级'],manual:true};
  }
  const item=index?.get(key);
  return {level:item?.score>=3?'high':item?.score>0?'significant':'normal',
    reasons:item?.reasons||[],manual:false};
}
export function priorityEnabled(options){
  return (options.mode==='smart'||options.mode==='deep')&&options.importance instanceof Map;
}
export function priorityBonus(doc){
  return doc.importance?.level==='high'?6:doc.importance?.level==='significant'?2:0;
}
