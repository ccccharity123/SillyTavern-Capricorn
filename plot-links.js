import { hasOwn } from './compat.js';
import {threadStatus} from './thread-status.js?v=4.8.0-rc.21';
import {eventMayBeCausal} from './event-phase.js?v=4.8.0-rc.20';

const name=value=>typeof value==='string'?value.trim().normalize('NFKC'):'';
export const plotTypes=['伏笔','约定','阶段目标','未完成事项','主线','支线','NPC目标'];
export function plotType(row){
  if(row?.kind!=='伏笔')return '';
  const value=name(row.fields?.类型||row.plotType);
  return plotTypes.includes(value)?value:'伏笔';
}
export function openAgenda(rows,isActive=()=>true){
  return rows.filter(row=>plotType(row)&&threadStatus(row.status)==='active'&&isActive(row));
}

const labels={
  前因事件:['前因','后续'],后续事件:['后续','前因'],关联事件:['关联','关联'],
};
const allowed=new Set(['事件','伏笔','成长','关系']);

// No inference from free text. Links are usable only when both endpoints and
// the exact source of the explicit relation are still active.
export function indexPlotLinks(rows,isActive=()=>true,sourceActive=()=>true) {
  const events=new Map(),links=new Map(),unique=new Set();
  const active=rows.filter(row=>allowed.has(row.kind)&&isActive(row));
  for(const row of active){
    if(row.kind!=='事件')continue;
    const title=name(row.title);
    if(!title)continue;
    if(events.has(title))events.set(title,null);
    else events.set(title,eventMayBeCausal(row)?row:null);
  }
  function add(from,to,label,owner,source){
    const key=JSON.stringify([from.id,to.id,label,owner.id,source]);
    if(unique.has(key))return;
    unique.add(key);
    if(!links.has(from.id))links.set(from.id,[]);
    links.get(from.id).push({row:to,label,ownerId:owner.id,ownerKind:owner.kind,source});
  }
  for(const row of active){
    if(!eventMayBeCausal(row))continue;
    const fields=row.fields||{};
    for(const [field,[forward,reverse]] of Object.entries(labels)){
      const values=fields[field];
      if(!Array.isArray(values))continue;
      // Last current explicit assignment owns the link; an empty assignment
      // clears it. Flashbacks cannot change the present causal graph.
      const history=(row.kind==='关系'?row.relationshipTimeline:row.stateTimeline)||[];
      let evidence;
      for(let i=history.length-1;i>=0;i--){
        const item=history[i];
        if(item.current&&hasOwn(item.changes||{},field)){evidence=item;break;}
      }
      if(!evidence||!Array.isArray(evidence.changes[field])||
        !sourceActive(evidence.source)||!row.sources?.includes(evidence.source))continue;
      const asserted=new Set(evidence.changes[field].map(name).filter(Boolean));
      for(const title of new Set(values.map(name).filter(Boolean))){
        if(!asserted.has(title))continue;
        const target=events.get(title);
        if(!target||target.id===row.id)continue;
        add(row,target,forward,row,evidence.source);
        add(target,row,reverse,row,evidence.source);
      }
    }
  }
  return links;
}
