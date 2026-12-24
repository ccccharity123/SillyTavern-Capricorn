import {traceContributions,isRestricted} from './traces.js?v=4.8.11';
import {parseStoryDate,dateKey} from './story-calendar.js?v=4.8.11';
import {explicitEventPhase,phaseLabel,eventMayBeCausal} from './event-phase.js?v=4.8.0-rc.20';
import {hasOwn} from './compat.js';

const stable=new Set(['出生日期','生日','出生年份','出生地','血型']);
const dynamic={
  人物:new Set(['状态','身份','所在地','存活状态']),
  关系:new Set(['状态','类型']),
  物品:new Set(['持有者','所有者','归属']),
  事件:new Set(['事件阶段']),
  伏笔:new Set(['状态','类型','阶段','目标人物','所属线路']),
};
const norm=v=>String(v??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
const unknown=/^(?:未知|不详|未明确|未确认|待确认|不确定|暂无|无记录|[?？—-]+)$/u;
const exactTime=when=>{
  const date=parseStoryDate(when);
  if(!date||date.end||date.uncertainEnd||!date.start.explicitYear||date.start.minute===null||date.start.rest)return null;
  return dateKey(date.start)*1440+date.start.minute;
};
function fieldValue(field,value){
  if(typeof value!=='string'||!value.trim()||value.length>120||/[\r\n]/u.test(value))return null;
  let key=norm(value);
  if(unknown.test(key))return null;
  if(field==='生日'||field==='出生日期'){
    const date=parseStoryDate(value);
    if(date?.start.explicitYear&&!date.end&&!date.uncertainEnd&&!date.start.rest&&date.start.minute===null)key=String(dateKey(date.start));
  }
  if(field==='血型')key=key.replace(/型$/u,'');
  return {value:value.trim(),key};
}
function marker(item){return [item.source,item.index];}
function reportId(id,field,kind,first,second){return JSON.stringify([id,field,kind,marker(first),marker(second)]);}
const sameMoment=(a,b)=>a.time!==null&&b.time!==null?a.time===b.time:a.floor===b.floor;

// Audit only canonical public contributions still present in the active ledger.
// Keep the latest unresolved pair for each field; ordinary state progression
// across floors is not itself evidence of a contradiction.
export function auditContinuity(entities,sourceRows,{limit=200,reviewed=[],sourceKeys=null}={}){
  const eligible=new Map();
  for(const row of entities||[]){
    if(row.auto!==true||!hasOwn(dynamic,row.kind)||typeof row.id!=='string'||typeof row.title!=='string'||row.title.length>100||
      !Array.isArray(row.sources)||!row.sources.length)continue;
    if(!row.sources.every(key=>hasOwn(sourceRows,key)&&Number.isSafeInteger(sourceRows[key]?.floor)))continue;
    eligible.set(row.id,{row,sources:new Set(row.sources),fields:new Map()});
  }
  const keys=(sourceKeys?[...new Set(sourceKeys)]:Object.keys(sourceRows||{}))
    .filter(key=>hasOwn(sourceRows,key)&&sourceRows[key]?.value&&Number.isSafeInteger(sourceRows[key].floor))
    .sort((a,b)=>sourceRows[a].floor-sourceRows[b].floor||a.localeCompare(b));
  for(const key of keys){
    for(const c of traceContributions(key,sourceRows[key])){
      const entry=eligible.get(c.id);
      if(!entry||!entry.sources.has(key)||!c.current)continue;
      if(isRestricted(c.row)){entry.fields.clear();continue;}
      const phase=c.kind==='事件'?explicitEventPhase(c.row):null;
      const assignments=c.kind==='事件'?(phase?[['事件阶段',phaseLabel[phase]]]:[]):Object.entries(c.row);
      for(const [field,raw] of assignments){
        const fixed=c.kind==='人物'&&stable.has(field);
        if(!fixed&&!dynamic[c.kind].has(field))continue;
        const value=fieldValue(field,raw);
        if(!value)continue;
        const point={...value,source:key,index:c.index,floor:c.floor,when:c.when,time:exactTime(c.when)};
        let state=entry.fields.get(field);
        if(!state){
          state={last:point,issue:null,moments:new Map()};
          if(!fixed&&point.time!==null)state.moments.set(point.time,point);
          entry.fields.set(field,state);continue;
        }
        // Detect a repeated explicit timestamp even with intervening states.
        // Retain only recent distinct moments for each dynamic field.
        const previous=(!fixed&&point.time!==null&&state.moments.get(point.time))||state.last;
        if(!fixed&&point.time!==null){
          state.moments.delete(point.time);state.moments.set(point.time,point);
          if(state.moments.size>64)state.moments.delete(state.moments.keys().next().value);
        }
        if(previous.key===point.key){
          if(!fixed&&!sameMoment(state.last,point)&&!(state.issue?.second.time!==null&&state.issue?.second.time===point.time))state.issue=null;
          // Preserve the first evidence for stable values and acknowledged pairs.
          if(!fixed)state.last=point;
          continue;
        }
        const coincident=sameMoment(previous,point);
        const reversal=c.kind==='事件'&&previous.value===phaseLabel.occurred&&point.value===phaseLabel.planned;
        if(fixed||coincident||reversal){
          const kind=reversal&&!coincident?'已发生后回到计划（可能为重复事件）':fixed?'稳定属性变更':previous.time!==null&&previous.time===point.time?'同一明确时刻不同值':'同楼不同值';
          state.issue={id:reportId(c.id,field,kind,previous,point),entityId:c.id,title:entry.row.title,
            entityKind:c.kind,field,kind,first:previous,second:point};
        }else state.issue=null;
        state.last=point;
      }
    }
  }
  const acknowledged=new Set(Array.isArray(reviewed)?reviewed:[]);
  const issues=[];
  for(const {fields} of eligible.values())for(const {issue} of fields.values())if(issue)issues.push({...issue,reviewed:acknowledged.has(issue.id)});
  // Unreviewed issues first, then newest evidence. A bounded view never erases data.
  issues.sort((a,b)=>Number(a.reviewed)-Number(b.reviewed)||b.second.floor-a.second.floor||a.id.localeCompare(b.id));
  return {issues:issues.slice(0,Math.max(0,limit)),total:issues.length,pending:issues.filter(i=>!i.reviewed).length};
}

export const reviewLimit=200;
export function updateConflictReview(values,id,reviewed){
  const existing=Array.isArray(values)?values.filter(v=>typeof v==='string'&&v.length<=1024):[];
  if(typeof id!=='string'||id.length>1024)return existing.slice(0,reviewLimit);
  return [...(reviewed?[id]:[]),...new Set(existing.filter(v=>v!==id))].slice(0,reviewLimit);
}

// Generation uses a bounded, query-local scan instead of auditing every floor.
// Unreviewed exact-title matches only; never infer a person from an alias or prose.
export function relevantContinuity(entities,sourceRows,categories,query,reviewed=[]){
  if(!sourceRows||!query)return [];
  const allowed=new Set(categories||[]),text=norm(query),names=new Map();
  for(const row of entities||[]){
    if(row.auto!==true||!hasOwn(dynamic,row.kind)||typeof row.title!=='string')continue;
    const key=norm(row.title);
    if(key.length<2||key.length>100)continue;
    names.set(key,names.has(key)?null:row);
  }
  const matches=[...names].filter(([key,row])=>row&&allowed.has(row.kind)&&text.includes(key))
    .sort((a,b)=>b[0].length-a[0].length);
  const selected=[],sourceKeys=new Set();
  for(const [key,row] of matches){
    if(selected.length>=3)break;
    if(selected.some(r=>norm(r.title).includes(key)))continue;
    selected.push(row);
    for(const source of (row.sources||[]).slice(-128))sourceKeys.add(source);
  }
  return auditContinuity(selected,sourceRows,{limit:12,reviewed,sourceKeys}).issues.filter(row=>!row.reviewed).slice(0,3);
}

// A named reference is not proof that the referenced event exists. Unresolved or
// ambiguous targets appear only in the review UI; no speculative link is injected.
export function auditReferenceGaps(entities,sourceRows,reviewed=[]){
  const active=(entities||[]).filter(row=>row.auto===true&&Array.isArray(row.sources)&&row.sources.length&&
    row.sources.every(k=>hasOwn(sourceRows,k)&&Number.isSafeInteger(sourceRows[k]?.floor)));
  const names=new Map(),ack=new Set(Array.isArray(reviewed)?reviewed:[]);
  const name=v=>typeof v==='string'?v.trim().normalize('NFKC'):'';
  for(const row of active)if(row.kind==='事件'){
    const key=name(row.title);if(key){const previous=names.get(key);names.set(key,previous===undefined&&eventMayBeCausal(row)?1:2);}
  }
  const result=[];
  for(const row of active){
    if(typeof row.title!=='string'||row.title.length>100||!eventMayBeCausal(row))continue;
    const timeline=row.kind==='关系'?row.relationshipTimeline:row.stateTimeline;
    if(!Array.isArray(timeline))continue;
    for(const field of ['前因事件','后续事件','关联事件']){
      let assertion;
      for(let i=timeline.length-1;i>=0;i--){
        const item=timeline[i];if(item.current&&hasOwn(item.changes||{},field)){assertion=item;break;}
      }
      if(!assertion||!row.sources.includes(assertion.source)||!Array.isArray(assertion.changes[field]))continue;
      const values=new Set((Array.isArray(row.fields?.[field])?row.fields[field]:[]).map(name));
      for(const [index,value] of assertion.changes[field].entries()){
        const title=name(value);
        if(!title||title.length>120||!values.has(title)||(names.get(title)===1&&!(row.kind==='事件'&&name(row.title)===title)))continue;
        const id=JSON.stringify([row.id,field,'gap',assertion.source,index]);
        result.push({id,title:row.title,entityId:row.id,entityKind:row.kind,field,kind:'关联目标待核实',
          first:{value:title,source:assertion.source,floor:assertion.floor,when:assertion.when},
          reviewed:ack.has(id)});
      }
    }
  }
  return result;
}
export function reviewContinuity(entities,sourceRows,reviewed=[]){
  const conflicts=auditContinuity(entities,sourceRows,{limit:200,reviewed});
  const gaps=auditReferenceGaps(entities,sourceRows,reviewed);
  const issues=[...conflicts.issues,...gaps].sort((a,b)=>Number(a.reviewed)-Number(b.reviewed)||
    (b.second||b.first).floor-(a.second||a.first).floor||a.id.localeCompare(b.id));
  return {issues:issues.slice(0,200),total:conflicts.total+gaps.length,
    pending:conflicts.pending+gaps.filter(g=>!g.reviewed).length};
}
