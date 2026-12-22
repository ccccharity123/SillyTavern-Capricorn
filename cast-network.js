import {hasOwn} from './compat.js';
import {eventMayBeCausal} from './event-phase.js?v=4.8.0-rc.20';

const generic=new Set(['哥哥','弟弟','姐姐','妹妹','妈妈','爸爸','老师','主人','他','她','你','我']);
const kinds=new Set(['关系','事件','成长','伏笔']);
const name=v=>typeof v==='string'?v.trim().normalize('NFKC').toLowerCase():'';
const valid=v=>typeof v==='string'&&v.trim().length>0&&v.length<=100&&!/[\p{Cc}\p{Cf}]/u.test(v);
const token=v=>valid(v)&&name(v).length>=2&&!generic.has(name(v))?name(v):'';
const uniqueAdd=(map,k,id)=>{if(k)map.set(k,map.has(k)&&map.get(k)!==id?null:id);};

export function buildCastNetwork(entities,sourceRows){
  const persons=new Map(),canonical=new Map(),aliases=new Map(),links=new Map(),byPerson=new Map();
  const active=(entities||[]).filter(row=>row.auto===true&&valid(row.title)&&Array.isArray(row.sources)&&row.sources.length&&
    row.sources.every(k=>hasOwn(sourceRows,k)&&Number.isSafeInteger(sourceRows[k]?.floor)));
  for(const row of active){
    if(row.kind!=='人物')continue;
    persons.set(row.id,row);uniqueAdd(canonical,name(row.title),row.id);
  }
  for(const row of persons.values()){
    for(const value of Array.isArray(row.fields?.别名)?row.fields.别名:[]){
      const key=token(value);
      if(key&&!canonical.has(key))uniqueAdd(aliases,key,row.id);
    }
  }
  const tokens=new Map([...canonical,...aliases].filter(([key])=>token(key)));
  for(const row of active){
    if(!kinds.has(row.kind)||!eventMayBeCausal(row)||!Array.isArray(row.fields?.人物)||!row.sources.includes(row.participantSource)||
      sourceRows[row.participantSource]?.floor!==row.participantFloor)continue;
    const labels=[...new Map(row.fields.人物.filter(valid).map(value=>[name(value),value.trim()])).values()];
    const ids=[],unresolved=[];
    for(const value of labels){
      // Participant links are exact canonical names, not aliases or substring matches.
      const id=canonical.get(name(value));
      if(id)ids.push(id);else unresolved.push(value);
    }
    if(!ids.length)continue;
    const edge={id:row.id,row,ids,unresolved,source:row.participantSource,floor:row.participantFloor};
    links.set(row.id,edge);
    for(const id of ids){
      if(!byPerson.has(id))byPerson.set(id,[]);
      byPerson.get(id).push(edge);
    }
  }
  return {persons,canonical,aliases,tokens,links,byPerson};
}

// Match longest non-overlapping titles first. Ambiguous matches block shorter
// overlapping aliases but never select a person. Latin words need boundaries.
export function castFocus(network,query){
  const text=name(query),hits=[];
  for(const [key,id] of network.tokens){
    let start=text.indexOf(key),count=0;
    while(start>=0&&count++<12){
      const end=start+key.length;
      if(!(/^[a-z0-9]/iu.test(key)&&/[a-z0-9]/iu.test(text[start-1]||''))&&
        !(/[a-z0-9]$/iu.test(key)&&/[a-z0-9]/iu.test(text[end]||'')))hits.push({key,id,start,end});
      start=text.indexOf(key,start+1);
    }
  }
  hits.sort((a,b)=>b.key.length-a.key.length||b.start-a.start||a.key.localeCompare(b.key));
  const selected=[],ids=new Set(),ambiguous=new Set();
  for(const hit of hits){
    if(selected.some(h=>h.start<hit.end&&hit.start<h.end))continue;
    selected.push(hit);
    if(hit.id)ids.add(hit.id);else ambiguous.add(hit.key);
  }
  return {ids,ambiguous};
}

export function castSelection(network,query,categories,limit=6){
  const focus=castFocus(network,query),allowed=new Set(categories||[]),ids=[...focus.ids].slice(0,4),q=name(query);
  const edges=[],seen=new Set();
  const lists=ids.map(id=>(network.byPerson.get(id)||[]).filter(e=>allowed.has(e.row.kind))
    .slice().sort((a,b)=>Number(q.includes(name(b.row.title)))-Number(q.includes(name(a.row.title)))||
      Number(b.row.kind==='关系')-Number(a.row.kind==='关系')||b.floor-a.floor||a.id.localeCompare(b.id)));
  const offsets=lists.map(()=>0);
  // Rotate among selected people so one busy NPC does not consume all slots.
  for(let round=0;round<3&&edges.length<limit;round++){
    for(let i=0;i<lists.length&&edges.length<limit;i++){
      const list=lists[i];
      while(offsets[i]<list.length&&seen.has(list[offsets[i]].id))offsets[i]++;
      const edge=list[offsets[i]++];
      if(edge){seen.add(edge.id);edges.push(edge);}
    }
  }
  return {focus,ids:allowed.has('人物')?ids:[],edges};
}

export function castLine(network,edge){
  const labels=edge.ids.map(id=>network.persons.get(id)?.title).filter(Boolean);
  return edge.row.kind+'｜'+edge.row.title+'：参与人物 '+labels.join('、')+
    (edge.unresolved.length?'；另有 '+edge.unresolved.length+' 位未唯一核实':'')+'（第 '+edge.floor+' 楼）';
}

// Use canonical cast links for name matching. Unknown entity labels can still
// match lexically; known aliases cannot accidentally select another person.
export function castNames(doc,network,focus){
  if(!network)return doc.names||[];
  if(network.persons.has(doc.key))return focus.ids.has(doc.key)?['cast:'+doc.key]:[];
  const edge=network.links.get(doc.key);
  const known=edge?edge.ids.filter(id=>focus.ids.has(id)).map(id=>'cast:'+id):[];
  return [...known,...(doc.names||[]).filter(n=>!network.tokens.has(name(n)))];
}
export function castDirect(doc,network,focus,query){
  const q=name(query);
  return castNames(doc,network,focus).some(n=>n.startsWith('cast:')&&network?focus.ids.has(n.slice(5)):q.includes(n));
}
