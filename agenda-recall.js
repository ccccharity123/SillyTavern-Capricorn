// Explicit public agenda continuity, independent of the model and real clock.
import {plotType} from './plot-links.js?v=4.8.0-rc.21';
import {threadStatus} from './thread-status.js?v=4.8.0-rc.21';
import {latestStoryClock,deadlineHint} from './story-calendar.js?v=4.8.0-rc.18';
import {castFocus} from './cast-network.js?v=4.8.0-rc.20';
import {hasOwn} from './compat.js';
const norm=v=>String(v??'').normalize('NFKC').trim().toLowerCase();
const short=(v,max=100)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\r\n\p{Cc}\p{Cf}]/u.test(v);
const own=(row,key)=>hasOwn(row||{},key);
const validSource=(row,item,sourceRows)=>item?.current===true&&row.sources.includes(item.source)&&
  Number.isSafeInteger(item.floor)&&item.floor===sourceRows[item.source]?.floor;
function publicRows(entities,sourceRows){
  return (entities||[]).filter(row=>row?.kind==='伏笔'&&row.auto===true&&short(row.title)&&typeof row.id==='string'&&
    Array.isArray(row.sources)&&row.sources.length&&row.sources.every(key=>own(sourceRows,key)&&Number.isSafeInteger(sourceRows[key]?.floor)&&sourceRows[key].floor>=0));
}
function requestKind(text){
  if(/未兑现|待兑现|尚未兑现|尚未履行|未履行/u.test(text))return '约定';
  if(/(?:未完成|尚未完成|待完成|待推进).{0,6}(?:阶段目标|目标)|(?:阶段目标|目标).{0,6}(?:未完成|尚未完成|待完成|待推进)/u.test(text))return '阶段目标';
  if(/未解决|未回收|待回收|待解决/u.test(text))return '伏笔';
  if(/未完成事项|尚未完成的事|还有什么没做|待办事项|未完成任务/u.test(text))return '*';
  return '';
}
function evidence(row,sourceRows,clock){
  const original=Array.isArray(row.stateTimeline)?row.stateTimeline:[];
  if(original.some(item=>item?.current===true&&!validSource(row,item,sourceRows)))return null;
  const timeline=original.filter(item=>validSource(row,item,sourceRows));
  const statuses=timeline.filter(item=>own(item.changes,'状态')&&short(item.changes.状态,60));
  const current=statuses[statuses.length-1];
  if(!current||norm(current.changes.状态)!==norm(row.status)||norm(row.fields?.状态)!==norm(row.status))return null;
  // Conflicting assignments on the same floor are not a verified current state.
  if(statuses.some(item=>item.floor===current.floor&&norm(item.changes.状态)!==norm(current.changes.状态)))return null;
  const status=threadStatus(row.status);
  if(status==='unknown')return null;
  const sources=new Set([current.source]);
  let opening=null;
  if(status==='active'){
    for(let i=statuses.length-1;i>=0;i--){
      const item=statuses[i],stage=threadStatus(item.changes.状态);
      if(stage==='resolved'||stage==='closed'||stage==='unknown')break;
      if(stage==='active')opening=item;
    }
    if(opening)sources.add(opening.source);
  }
  const latest=field=>{for(let i=timeline.length-1;i>=0;i--)if(own(timeline[i].changes,field))return timeline[i];};
  const due=latest('期限'),promise=latest('约定'),goal=latest('目标');
  const type=plotType(row);
  const typeAssertion=latest('类型');
  if(typeAssertion&&norm(typeAssertion.changes.类型)===norm(row.fields?.类型))sources.add(typeAssertion.source);
  let line=type+'｜'+row.title+'：当前 '+row.status+'（第 '+current.floor+' 楼）';
  if(opening&&opening.floor!==current.floor)line+='；本轮待处理起于第 '+opening.floor+' 楼';
  const detail=type==='约定'?['约定',promise]:type==='阶段目标'?['目标',goal]:null;
  if(detail&&short(row.fields?.[detail[0]],80)&&norm(detail[1]?.changes?.[detail[0]])===norm(row.fields[detail[0]])){
    line+='；'+detail[0]+'：'+row.fields[detail[0]];sources.add(detail[1].source);
  }
  if(due&&short(row.fields?.期限,60)&&norm(due.changes.期限)===norm(row.fields.期限)){
    line+='；期限：'+row.fields.期限;sources.add(due.source);
    const hint=status==='active'?deadlineHint(row.fields.期限,clock):'';
    if(hint&&clock?.source){line+='（'+hint+'，依据第 '+clock.floor+' 楼剧情日期）';sources.add(clock.source);}
  }
  if(status!=='active')line+='；不作为待完成事项';
  return {id:row.id,line,status,type,floor:current.floor,sources:[...sources]};
}

export function planAgendaRecall(entities,sourceRows,categories,query,{castNetwork,causalEvidence=[],excludeIds=[]}={}){
  if(!sourceRows||!query||!categories?.includes('伏笔'))return [];
  const text=norm(query),active=publicRows(entities,sourceRows),names=new Map(),excluded=new Set(excludeIds);
  for(const row of active){const key=norm(row.title);names.set(key,names.has(key)?null:row);}
  const linked=new Set(causalEvidence.flatMap(edge=>[edge.fromId,edge.toId]));
  const kind=requestKind(text),focus=castNetwork?castFocus(castNetwork,query):null;
  const scoped=!!(focus?.ids.size||focus?.ambiguous.size);
  const ranked=[],hits=[];
  for(const title of names.keys()){
    if(title.length<2)continue;
    let at=text.indexOf(title),count=0;
    while(at>=0&&count++<12){
      const end=at+title.length;
      if(!(/^[a-z0-9]/u.test(title)&&/[a-z0-9]/u.test(text[at-1]||''))&&
         !(/[a-z0-9]$/u.test(title)&&/[a-z0-9]/u.test(text[end]||'')))hits.push({title,start:at,end});
      at=text.indexOf(title,at+1);
    }
  }
  hits.sort((a,b)=>b.title.length-a.title.length||a.start-b.start);
  const chosen=[];
  for(const hit of hits)if(!chosen.some(h=>h.start<hit.end&&hit.start<h.end))chosen.push(hit);
  const exact=new Set(chosen.map(hit=>hit.title).filter(title=>!['约定','伏笔','目标','事项','未完成事项'].includes(title)||text===title));
  // Exact named agenda, causal endpoints, or explicit pending-list request.
  for(const [title,row] of names){
    if(!row||excluded.has(row.id))continue;
    const direct=exact.has(title);
    const related=linked.has(row.id);
    const list=!!kind&&threadStatus(row.status)==='active'&&(kind==='*'||plotType(row)===kind)&&
      (!scoped||castNetwork.links.get(row.id)?.ids.some(id=>focus.ids.has(id)));
    if(direct||related||list)ranked.push({row,rank:direct?3:related?2:1});
  }
  ranked.sort((a,b)=>b.rank-a.rank||(a.row.stateFloor??0)-(b.row.stateFloor??0)||a.row.id.localeCompare(b.row.id));
  const candidates=ranked.slice(0,12);
  const clock=candidates.some(({row})=>short(row.fields?.期限,60)&&threadStatus(row.status)==='active')?latestStoryClock(sourceRows):null;
  const result=[];
  for(const {row} of candidates){
    const item=evidence(row,sourceRows,clock);
    if(item)result.push(item);
    if(result.length>=3)break;
  }
  return result;
}

export function agendaEvidenceActive(entities,sourceRows,categories,item){
  if(!categories?.includes('伏笔'))return false;
  const rows=publicRows(entities,sourceRows),row=rows.find(r=>r.id===item.id);
  if(!row||rows.filter(r=>norm(r.title)===norm(row.title)).length!==1)return false;
  const current=evidence(row,sourceRows,short(row.fields?.期限,60)&&threadStatus(row.status)==='active'?latestStoryClock(sourceRows):null);
  return !!current&&current.line===item.line&&JSON.stringify(current.sources)===JSON.stringify(item.sources);
}
