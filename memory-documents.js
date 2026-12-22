import {protectedRecallHit} from './memory-lifecycle.js?v=4.8.0-rc.22';
import {castSelection,castDirect} from './cast-network.js?v=4.8.0-rc.20';
import {summaryImportance,priorityEnabled} from './memory-priority.js?v=4.8.0-rc.22';
import { hasOwn } from './compat.js';
import {chapterSize,chapterGroups,chapterDocument} from './layers.js?v=4.8.0-rc.13';
import { entityProjection, entityScene, excerpt, summaryProjection, tokenize } from './hybrid.js?v=4.8.0-rc.22';

const candidateChars = 512 * 1024;
const candidateCount = 512;
export const shardThreshold = 4000;

// Keep summary bodies in their authoritative rows. The index and ranking only request projections in bounded runs.
export function createDocumentCorpus(rows, entities, options = {}) {
  const entries = Object.keys(rows).sort((a, b) => (rows[a].sourceMessage ?? -1) - (rows[b].sourceMessage ?? -1));
  const recent = new Set(entries.slice(-3));
  const enablePriority=priorityEnabled(options),protectedRecent=new Set(entries.slice(-12));
  const categories = new Set(options.categories || []);
  const pins = new Set(options.pins || []);
  const entityRows = new Map();
  const history = options.mode === 'deep' ? 5 : options.mode === 'smart' ? 2 : 0;
  if (options.mode !== 'archive') {
    for (const row of entities) if (categories.has(row.kind)) entityRows.set(row.id, row);
  }
  const summary = key => {
    const doc=summaryProjection(key,rows[key]),name=options.meta?.[key]?.chapter;
    return {...doc,search:name?name+' '+doc.search:doc.search,pin:!!options.meta?.[key]?.star,recent:recent.has(key),...(enablePriority?{importance:summaryImportance(key,options.meta,options.importance),protectedRecent:protectedRecent.has(key)}:{})};
  };
  const entity = row => ({ ...entityProjection(row, history), pin: pins.has(row.id) });

  const groups=options.layers?chapterGroups(rows,options.meta,chapterSize,entries).filter(group=>group.keys.length>1):[];
  const chapterIndex=new Map(groups.map(group=>['c:'+JSON.stringify(group.keys),group]));
  function* chapters(){
    for(const group of groups)yield chapterDocument(group,rows);
  }

  function* documents() {
    for (const key of entries) yield summary(key);
    for (const row of entityRows.values()) yield entity(row);
    if (options.layers) yield* chapters();
  }

  function resolve(id) {
    const key = id.slice(2);
    if (id.startsWith('s:') && hasOwn(rows, key)) return summary(key);
    if (id.startsWith('e:') && entityRows.has(key)) return entity(entityRows.get(key));
    const group=chapterIndex.get(id);
    if(group)return chapterDocument(group,rows);
  }

  function* sceneEntities() {
    for (const row of entityRows.values()) yield entityScene(row);
  }

  function candidates(ranks, scene, echo, anchor, references=[]) {
    const chosen = new Map();
    let used = 0;
    const add = (doc, maxChars=candidateChars) => {
      if (!doc || chosen.has(doc.id) || chosen.size >= candidateCount) return;
      const size = doc.search.length + doc.line.length;
      if (used + size > maxChars) {
        if(doc.kind==='chapter'){
          doc={...doc,search:doc.search.slice(0,2048)};
          if(used+doc.search.length+doc.line.length>maxChars)return;
          chosen.set(doc.id,doc);used+=doc.search.length+doc.line.length;return;
        }
        // Keep the source body available for a query-relevant summary excerpt.
        if (doc.kind !== 'summary' || chosen.size >= candidateCount - 1) return;
        const label='楼层 '+doc.floor+'｜'+(doc.storyTime||'时间未确认')+'｜'+doc.title+'：';
        const visible = excerpt(String(doc.body||''), scene.query, 1600);
        if(!visible)return;
        doc = { ...doc, search: doc.search.slice(0, 2048), line: label+visible, excerpted:true };
        if (used + doc.search.length + doc.line.length > maxChars) return;
      }
      chosen.set(doc.id, doc);
      used += doc.search.length + doc.line.length;
    };
    // Exact locators bypass saturated lexical ranks, but remain bounded by the candidate ceiling.
    const referenceShare=Math.floor(candidateChars*.35/Math.max(1,references.length));
    for(const id of references)add(resolve(id),Math.min(candidateChars*.35,used+referenceShare));
    // First protect the verified historical anchor and recent context.
    if(anchor)add(resolve(anchor),candidateChars*.45);
    for (const key of recent) add(summary(key),candidateChars*.5);
    // Give pins and explicitly mentioned entities a bounded reservation.
    const reserved=candidateChars*.55;
    for (let i=entries.length-1;i>=0;i--) {
      if(chosen.size>=64||used>=reserved*.85)break;
      const key=entries[i];
      if(options.meta?.[key]?.star)add(summary(key),reserved*.85);
    }
    for (const id of pins) {
      if (chosen.size>=96||used>=reserved)break;
      if(entityRows.has(id))add(entity(entityRows.get(id)),reserved);
    }
    const cast=options.castNetwork?castSelection(options.castNetwork,scene.castQuery||scene.primary||scene.query,options.categories):null;
    if(cast){
      const relevant=[...cast.ids,...cast.edges.map(edge=>edge.id)];
      for(const id of relevant){
        if(chosen.size>=128||used>=reserved)break;
        if(entityRows.has(id))add(entity(entityRows.get(id)),reserved);
      }
    }
    const mentioned = scene.query.normalize('NFKC').toLowerCase();
    // Reserve explicitly named/ranked threads ahead of broad participant matches.
    const threadLimit=candidateChars*.65;
    const orderedRanks=[...ranks].filter(([,score])=>score>0).sort((a,b)=>b[1]-a[1]);
    for (const row of entityRows.values()) {
      if (chosen.size >= 144 || used >= threadLimit) break;
      if (row.kind === '伏笔'&&mentioned.includes(String(row.title).normalize('NFKC').toLowerCase())) add(entity(row),threadLimit);
    }
    for(const [id] of orderedRanks){
      if(chosen.size>=160||used>=threadLimit)break;
      if(id.startsWith('e:')&&entityRows.get(id.slice(2))?.kind==='伏笔')add(resolve(id),threadLimit);
    }
    for(const id of Object.keys(echo||{})){
      if(chosen.size>=160||used>=threadLimit)break;
      if(id.startsWith('e:')&&entityRows.get(id.slice(2))?.kind==='伏笔')add(resolve(id),threadLimit);
    }
    // Preserve ordinary entity space as well; fill unused room with thread state.
    for (const row of entityRows.values()) {
      if (chosen.size >= 176 || used >= candidateChars*.72) break;
      if(cast?castDirect({key:row.id,...entityScene(row)},options.castNetwork,cast.focus,scene.query):entityScene(row).names.some(name=>mentioned.includes(name)))add(entity(row),candidateChars*.72);
    }
    for (const row of entityRows.values()) {
      if (chosen.size >= 192 || used >= candidateChars*.74) break;
      if (row.kind === '伏笔') add(entity(row),candidateChars*.74);
    }
    // Relevant high-priority summaries get a small bounded reservation, never
    // a global recall of old unrelated facts. Normal ranks still retain room.
    if(enablePriority){
      const ranked=orderedRanks.slice(0,48);
      const terms=tokenize(scene.primary??scene.query);
      let protectedCount=0;
      for(const [position,[id]] of ranked.entries()){
        if(protectedCount>=8||used>=candidateChars*.78)break;
        if(!id.startsWith('s:'))continue;
        const doc=resolve(id);
        if(!doc||!(position<24&&doc.importance?.level==='high')&&!protectedRecallHit(doc,position+1,terms))continue;
        const before=chosen.size;add(doc,candidateChars*.78);
        if(chosen.size>before)protectedCount++;
      }
    }
    for (const [id] of orderedRanks) add(resolve(id));
    for (const id of Object.keys(echo || {})) add(resolve(id));
    // Fill unused room with excluded stars and related records.
    for (const key in options.meta) {
      if(chosen.size>=candidateCount||used>=candidateChars)break;
      if(options.meta[key]?.star&&hasOwn(rows,key))add(summary(key));
    }
    return [...chosen.values()];
  }

  return { documents, resolve, candidates, sceneEntities };
}
