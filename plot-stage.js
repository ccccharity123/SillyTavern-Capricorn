// Explicit, source-backed storyline states. Never invent a plot, advance a
// stage, assign a goal from participation, or close a child with its parent.
import {plotType} from './plot-links.js?v=4.8.0-rc.21';
import {threadStatus} from './thread-status.js?v=4.8.0-rc.21';
import {explicitMoment} from './event-phase.js?v=4.8.0-rc.20';
import {causalSeeds} from './causal-recall.js?v=4.8.0-rc.21';
import {castFocus} from './cast-network.js?v=4.8.0-rc.20';
import {traceContributions,isRestricted} from './traces.js?v=4.8.0-rc.21';
import {hasOwn} from './compat.js';

export const plotStageTypes=['主线','支线','NPC目标','阶段目标'];
const lineTypes=new Set(['主线','支线']);
const stageTypes=new Set(plotStageTypes);
const norm=value=>typeof value==='string'?value.trim().normalize('NFKC').toLowerCase():'';
const short=(value,max=100)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(value);
const known=value=>short(value)&&!/^(未知|不详|未明确|未确认|待确认|不确定|暂无|无记录|[?？—-]+)$/u.test(norm(value));
const active=(row,sourceRows)=>row?.auto===true&&short(row.title)&&typeof row.id==='string'&&Array.isArray(row.sources)&&row.sources.length&&
  row.sources.every(key=>hasOwn(sourceRows,key)&&Number.isSafeInteger(sourceRows[key]?.floor)&&sourceRows[key].floor>=0);
const sameMoment=(a,b)=>a.moment!==null&&b.moment!==null?a.moment===b.moment:a.floor===b.floor;
const valkey=value=>Array.isArray(value)?JSON.stringify(value):norm(value);
export const staleFloorGap=50;
const fields=['类型','状态','阶段','目标','所属线路','目标人物','阶段进展','最近行动'];
export function isPlotStage(row){
  return row?.kind==='伏笔'&&stageTypes.has(plotType(row));
}
function buildIndex(entities,sourceRows,categories){
  const names=new Map(),rows=new Map(),lines=new Map(),people=new Map(),personNames=new Map(),all=new Map();
  let anchor=null;
  const allowed=new Set(categories||[]);
  const put=(map,key,row)=>map.set(key,map.has(key)?null:row);
  for(const row of entities||[]){
    if(!active(row,sourceRows))continue;
    const key=norm(row.title);
    for(const source of row.sources){const floor=sourceRows[source].floor;if(!anchor||floor>anchor.floor||floor===anchor.floor&&source<anchor.source)anchor={source,floor};}
    if(key.length>=2)put(names,key,row);
    if(row.kind==='人物'){put(personNames,key,row);if(allowed.has('人物'))put(people,key,row);}
    if(!allowed.has('伏笔')||row.kind!=='伏笔')continue;
    all.set(row.id,row);
    if(lineTypes.has(plotType(row)))put(lines,key,row);
  }
  for(const row of all.values())rows.set(row.id,row);
  for(const row of personNames.values())if(row)rows.set(row.id,row);
  const personTokens=new Map([...personNames].filter(([key])=>key.length>=2).map(([key,row])=>[key,row?.id??null]));
  return {names,rows,lines,people,personTokens,all,sourceRows,cache:new Map(),anchor:()=>anchor};
}
// Only the most recent 128 current explicit stage assignments are consulted.
// Verify that the derived field agrees with its current source, including
// explicit empty-array clears and same-moment contradictions.
function core(index,row){
  if(index.cache.has(row.id))return index.cache.get(row.id);
  const {sourceRows}=index;
  const timeline=Array.isArray(row.stateTimeline)?row.stateTimeline:[];
  const sources=new Set(row.sources);
  const items=[];
  for(let i=timeline.length-1;i>=0&&items.length<128;i--){
    const item=timeline[i];
    if(item?.current!==true)continue;
    if(!sources.has(item.source)||sourceRows[item.source]?.floor!==item.floor){index.cache.set(row.id,null);return null;}
    items.push({...item,moment:explicitMoment(item.when)});
  }
  const field=key=>{
    const latest=items.find(i=>hasOwn(i.changes||{},key));
    if(!latest||valkey(latest.changes[key])!==valkey(row.fields?.[key]))return null;
    if(items.some(i=>hasOwn(i.changes||{},key)&&sameMoment(i,latest)&&valkey(i.changes[key])!==valkey(latest.changes[key])))return null;
    return {value:latest.changes[key],source:latest.source,floor:latest.floor};
  };
  const type=field('类型'),status=field('状态');
  const legacy=!hasOwn(row.fields||{},'类型')&&plotType(row)==='伏笔';
  if((!type&&!legacy)||!status||type&&norm(type.value)!==norm(plotType(row))||norm(status.value)!==norm(row.status)||threadStatus(status.value)==='unknown'){
    index.cache.set(row.id,null);return null;
  }
  const values=Object.fromEntries(fields.slice(2).map(key=>[key,field(key)]));
  const recent=items.find(i=>fields.some(key=>hasOwn(i.changes||{},key)));
  let priorStage=null;
  if(known(values.阶段?.value)){
    const latest=items.find(i=>hasOwn(i.changes||{},'阶段'));
    for(const item of items.slice(items.indexOf(latest)+1)){
      if(hasOwn(item.changes||{},'类型')&&norm(item.changes.类型)!==norm(type?.value)||
         ['closed','resolved'].includes(threadStatus(item.changes?.状态)))break;
      const value=item.changes?.阶段;
      if(!known(value)||norm(value)===norm(values.阶段.value))continue;
      if(items.some(i=>hasOwn(i.changes||{},'阶段')&&sameMoment(i,item)&&valkey(i.changes.阶段)!==valkey(value)))break;
      priorStage={value,source:item.source,floor:item.floor};break;
    }
  }
  const info={row,type,status,state:threadStatus(status.value),values,recent,priorStage};
  index.cache.set(row.id,info);return info;
}
function owner(index,info){
  const value=info.values.目标人物;
  if(plotType(info.row)!=='NPC目标'||!known(value?.value))return null;
  const row=index.people.get(norm(value.value));
  if(!row)return null;
  // A name is not an alias grant. Bind to a current explicit public
  // person source, not a participant list or an inferred speaker.
  for(const key of row.sources.slice(-128).reverse()){
    const match=[...traceContributions(key,index.sourceRows[key])].some(c=>c.id===row.id&&c.current&&!isRestricted(c.row)&&norm(c.title)===norm(row.title));
    if(match)return {row,source:key,assertion:value.source};
  }
  return null;
}
function parent(index,info){
  const value=info.values.所属线路;
  if(!known(value?.value)||plotType(info.row)==='主线')return null;
  const row=index.lines.get(norm(value.value));
  if(!row||row.id===info.row.id||plotType(info.row)==='支线'&&plotType(row)!=='主线')return null;
  const verified=core(index,row);
  if(!verified)return null;
  return {row,info:verified,source:value.source};
}
function evidence(index,info,stale=false){
  if(!info)return null;
  const {row,type,status,state,values,recent}=info;
  const sources=new Set([type?.source,status.source].filter(Boolean));
  let line=plotType(row)+'｜'+row.title+'：'+status.value+'（第 '+status.floor+' 楼）';
  const add=(field,item)=>{if(known(item?.value)){line+='；'+field+'：'+item.value.trim()+'（第 '+item.floor+' 楼）';sources.add(item.source);}};
  add('阶段',values.阶段);add('上一明确阶段（不等于已完成）',info.priorStage);add('目标',values.目标);
  // A disputed stage does not authorize a current progress claim.
  if(!hasOwn(row.fields||{},'阶段')||known(values.阶段?.value)){
    add('阶段进展',values.阶段进展);add('最近行动',values.最近行动);
  }
  const person=owner(index,info);
  if(person){line+='；目标人物：'+person.row.title;sources.add(person.assertion);sources.add(person.source);}
  const link=parent(index,info);
  if(link){line+='；所属线路：'+link.row.title+'（'+link.info.status.value+'，子事项状态独立）';sources.add(link.source);sources.add(link.info.type.source);sources.add(link.info.status.source);}
  if(state==='closed'||state==='resolved')line+='；不自动重开，不代表整个故事结束';
  if(state==='paused')line+='；不自动恢复推进';
  let gap=null;
  if(stale){
    const anchor=index.anchor();
    if(state!=='active'||!recent||!anchor||(gap=anchor.floor-recent.floor)<staleFloorGap)return null;
    line+='；距最新有效公开档案 '+gap+' 楼未见新的阶段记录，仅待核对';
    sources.add(recent.source);sources.add(anchor.source);
  }
  return {id:row.id,line,sources:[...sources],type:plotType(row),state,stale,gap};
}
function intent(query){
  const text=norm(query);
  if(/长期.{0,5}(未解决|未更新|未推进|未完成)|久未(推进|更新|解决)/u.test(text))return 'stale';
  if(/已结束.{0,4}(主线|支线|线路)|已结(主线|支线|线路)|(?:主线|支线|线路).{0,4}已结束/u.test(text))return 'closed';
  if(/主线/u.test(text)&&/支线/u.test(text))return 'lines';
  if(/^主线$|主线.{0,5}(进度|阶段|状态|目标|进展)|当前主线|主线有哪些/u.test(text))return '主线';
  if(/^支线$|支线.{0,5}(进度|阶段|状态|目标|进展)|当前支线|支线有哪些/u.test(text))return '支线';
  if(/npc\s*目标|角色目标|独立目标/u.test(text))return 'NPC目标';
  if(/剧情阶段|阶段进度|阶段目标/u.test(text))return 'all';
  return '';
}
export const isStaleStageQuery=query=>intent(query)==='stale';
export function planPlotStage(entities,sourceRows,categories,query){
  if(!sourceRows||!query||!categories?.includes('伏笔'))return [];
  const index=buildIndex(entities,sourceRows,categories),request=intent(query);
  const seeds=causalSeeds(index,query),direct=new Set(seeds.filter(isPlotStage).map(r=>r.id));
  const focus=castFocus({tokens:index.personTokens},query),people=focus.ids;
  if(!direct.size&&!request&&!(people.size&&/目标/u.test(query)))return [];
  const ranked=[];
  for(const row of index.all.values()){
    const type=plotType(row);
    if(index.names.get(norm(row.title))!==row||!isPlotStage(row)&&request!=='stale')continue;
    const explicit=direct.has(row.id);
    const possibleOwner=type==='NPC目标'&&people.size>0&&/目标/u.test(query)&&[...people].some(id=>norm(index.rows.get(id)?.title)===norm(row.fields?.目标人物));
    const list=request==='stale'||request==='closed'&&lineTypes.has(type)||request==='lines'&&lineTypes.has(type)||request==='all'||request===type;
    if(!explicit&&!possibleOwner&&!list)continue;
    if((people.size||focus.ambiguous.size)&&type==='NPC目标'&&!explicit&&!possibleOwner)continue;
    if((people.size||focus.ambiguous.size)&&/目标/u.test(query)&&request==='all'&&!explicit&&!possibleOwner)continue;
    const info=core(index,row);
    if(!info)continue;
    const scopedOwner=possibleOwner&&owner(index,info);
    if(possibleOwner&&!explicit&&!scopedOwner)continue;
    if(!explicit&&!scopedOwner){
      if(request==='closed'&&!['closed','resolved'].includes(info.state))continue;
      if(request!=='closed'&&info.state!=='active')continue;
    }
    const item=evidence(index,info,request==='stale');
    if(!item)continue;
    ranked.push({item,rank:explicit?3:scopedOwner?2:1,floor:info.recent?.floor??info.status.floor});
  }
  ranked.sort((a,b)=>b.rank-a.rank||(request==='stale'?a.floor-b.floor:b.floor-a.floor)||a.item.id.localeCompare(b.item.id));
  return ranked.slice(0,3).map(x=>x.item);
}
export function plotStageEvidenceActive(entities,sourceRows,categories,item){
  if(!sourceRows||!categories?.includes('伏笔'))return false;
  const index=buildIndex(entities,sourceRows,categories),row=index.all.get(item.id);
  if(!row||index.names.get(norm(row.title))!==row||!isPlotStage(row)&&!item.stale)return false;
  const current=evidence(index,core(index,row),item.stale);
  return current?.line===item.line&&JSON.stringify(current.sources)===JSON.stringify(item.sources);
}
// Read-only dossier overview. No stored state or scheduled advancement.
export function plotStageOverview(entities,sourceRows){
  const index=buildIndex(entities,sourceRows,['人物','伏笔']),verified=new Map(),stale=new Set();
  for(const row of index.all.values()){
    if(index.names.get(norm(row.title))!==row)continue;
    const info=core(index,row);
    if(!info)continue;
    verified.set(row.id,info.state);
    if(info.state==='active'&&info.recent&&index.anchor()?.floor-info.recent.floor>=staleFloorGap)stale.add(row.id);
  }
  return {verified,stale};
}
