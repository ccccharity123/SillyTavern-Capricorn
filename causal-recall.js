import {indexPlotLinks} from './plot-links.js?v=4.8.0-rc.6';
import {hasOwn} from './compat.js';

const norm=value=>String(value??'').trim().normalize('NFKC').toLowerCase();
const types=new Set(['事件','关系','成长','伏笔']);
const safeTitle=row=>typeof row.title==='string'&&row.title.trim().length>=2&&row.title.length<=100&&!/[\r\n]/u.test(row.title);

// Only the current public ledger is accepted. Neither free text nor remembered
// rank/echo can invent a causal edge. A label carries its actual assertion source.
export function causalGraph(entities,sourceRows,categories){
  const enabled=new Set(categories||[]);
  const active=row=>row.auto===true&&types.has(row.kind)&&safeTitle(row)&&
    Array.isArray(row.sources)&&row.sources.length>0&&row.sources.every(k=>hasOwn(sourceRows,k)&&Number.isSafeInteger(sourceRows[k]?.floor)&&sourceRows[k].floor>=0);
  const canonical=entities.filter(active);
  const graph=indexPlotLinks(canonical,()=>true,k=>hasOwn(sourceRows,k));
  const rows=new Map(canonical.filter(row=>enabled.has(row.kind)).map(row=>[row.id,row]));
  // Ambiguity is assessed before category filtering.
  const names=new Map();
  for(const row of canonical){const key=norm(row.title);names.set(key,names.has(key)?null:row);}
  const edges=new Map();
  for(const [id,links] of graph){
    if(!rows.has(id))continue;
    const current=links.filter(e=>rows.has(e.row.id)&&rows.has(e.ownerId)&&
      Number.isSafeInteger(sourceRows[e.source]?.floor)&&sourceRows[e.source].floor>=0);
    if(current.length)edges.set(id,current);
  }
  return {rows,names,edges};
}

function evidence(from,edge,sourceRows){
  const to=edge.row;
  const pair=edge.label==='前因'?[to,from]:[from,to];
  if(edge.label==='关联')pair.sort((a,b)=>a.id.localeCompare(b.id));
  const relation=edge.label==='关联'?'关联':'因果';
  const floor=sourceRows[edge.source].floor;
  const id=JSON.stringify([relation,pair[0].id,pair[1].id]);
  const title=row=>row.kind+'｜'+row.title;
  const line=relation==='关联'
    ? title(pair[0])+' ↔ '+title(pair[1])+'（仅关联，第 '+floor+' 楼）'
    : title(pair[0])+' → '+title(pair[1])+'（显式前因/后续，第 '+floor+' 楼）';
  const owner=from.id===edge.ownerId?from:to;
  const timeline=owner.kind==='关系'?owner.relationshipTimeline:owner.stateTimeline;
  const field=edge.label==='关联'?'关联事件':owner.id===from.id
    ?(edge.label==='前因'?'前因事件':'后续事件'):(edge.label==='前因'?'后续事件':'前因事件');
  let assertion;
  for(let i=(timeline||[]).length-1;i>=0;i--){const item=timeline[i];if(item.source===edge.source&&item.current&&hasOwn(item.changes||{},field)){assertion=item;break;}}
  const note=['状态','变化','情感变化','结果'].flatMap(key=>{
    const value=assertion?.changes?.[key];
    return typeof value==='string'&&value.length<=60&&!/[\r\n]/u.test(value)?[key+'：'+value]:[];
  }).join('；');
  return {id,line:line+(note?'｜该楼'+note:''),relation,fromId:pair[0].id,toId:pair[1].id,
    ownerId:edge.ownerId,ownerKind:edge.ownerKind,source:edge.source,floor};
}

// Up to three unambiguous exact titles, two causal hops, eight edges.
// Association can be displayed but never expanded into a causal chain.
export function planCausalRecall(entities,sourceRows,categories,query){
  if(!sourceRows||!query)return [];
  const {rows,names,edges}=causalGraph(entities,sourceRows,categories);
  const text=norm(query);
  const matches=[...names].filter(([key,row])=>row&&rows.has(row.id)&&text.includes(key))
    .sort((a,b)=>b[0].length-a[0].length||text.lastIndexOf(b[0])-text.lastIndexOf(a[0]));
  const seeds=[];
  for(const [key,row] of matches){
    if(seeds.length>=3)break;
    if(!seeds.some(s=>s.key.includes(key)))seeds.push({key,row});
  }
  const queue=seeds.map(({row})=>({row,depth:0})),visited=new Set(queue.map(v=>v.row.id));
  const result=[],seen=new Set();
  for(let i=0;i<queue.length&&result.length<8;i++){
    const {row,depth}=queue[i];
    const links=edges.get(row.id)||[];
    // Local traversal first considers causes, then consequences, then associations.
    // Inspect at most 24 edges per node; never recurse over an association.
    const rank={前因:0,后续:1,关联:2};
    const ordered=[...links].sort((a,b)=>rank[a.label]-rank[b.label]||sourceRows[b.source].floor-sourceRows[a.source].floor);
    let accepted=0;
    for(const edge of ordered.slice(0,24)){
      if(result.length>=8||accepted>=3)break;
      const item=evidence(row,edge,sourceRows);
      if(seen.has(item.id))continue;
      seen.add(item.id);result.push(item);accepted++;
      if(depth===0&&edge.label!=='关联'&&!visited.has(edge.row.id)){
        visited.add(edge.row.id);queue.push({row:edge.row,depth:1});
      }
    }
  }
  return result;
}

// Revalidate links before rendering a source jump after edits or rerolls.
export function causalEvidenceActive(graph,item,sourceRows){
  const from=graph.rows.get(item.fromId);
  if(!from)return false;
  return (graph.edges.get(from.id)||[]).some(edge=>{
    const current=evidence(from,edge,sourceRows);
    return current.id===item.id&&current.source===item.source&&current.ownerId===item.ownerId&&current.line===item.line;
  });
}
