// Recall-only lifecycle. No persistent changes, classification of prose,
// irreversible merging, or retention of private cognition.
import {hasOwn} from './compat.js';
export const echoLimit=32;
export const echoOnlyLimit=2;
const maxVersionChars=4096;
export function echoVersion(doc){
  if(!doc||!['entity','summary'].includes(doc.kind)||typeof doc.id!=='string')return null;
  // Exact current text and source identity; do not rely on a lossy digest.
  if(String(doc.body??'').length>maxVersionChars||String(doc.line??'').length>maxVersionChars||Array.isArray(doc.sources)&&doc.sources.length>128)return null;
  const parts=doc.kind==='summary'?[doc.id,doc.floor,doc.title,doc.storyTime,doc.body,doc.line]:
    [doc.id,doc.sources,doc.currentLine,doc.line,doc.thread?.status];
  const version=JSON.stringify(parts);
  return version.length<=maxVersionChars?version:null;
}
export function retainEcho(docs,previous={},versions,advance=false){
  const live=new Map(docs.map(doc=>[doc.id,doc])),result=Object.create(null);
  let count=0;
  for(const [id,value] of Object.entries(previous||{})){
    if(count>=echoLimit)break;
    const doc=live.get(id),life=Math.max(0,Math.min(3,Math.floor(Number(value)||0))-(advance?1:0));
    if(!doc||!life||doc.thread&&!doc.mainline||doc.importance?.level==='low'&&doc.importance.manual)continue;
    if(versions!==undefined&&(!hasOwn(versions||{},id)||echoVersion(doc)!==versions[id]))continue;
    result[id]=life;count++;
  }
  return result;
}
export function nextEcho(picked,candidates,life){
  const echo=Object.create(null),echoEvidence=Object.create(null);
  let count=0;
  for(const doc of candidates){
    if(count>=echoLimit)break;
    if(!picked.has(doc.id)||!life[doc.id]||doc.thread&&!doc.mainline)continue;
    const version=echoVersion(doc);
    if(version===null)continue;
    echo[doc.id]=life[doc.id];echoEvidence[doc.id]=version;count++;
  }
  return {echo,echoEvidence};
}

// Extended rank reservation requires corroborating query terms, not an old
// importance label alone. Unrelated distant evidence remains searchable.
export function protectedRecallHit(doc,position,terms){
  if(doc?.kind!=='summary'||!doc.importance?.protection?.length||!Number.isFinite(position)||position>48)return false;
  const text=String(doc.search||'').normalize('NFKC').toLowerCase();
  let hits=0;
  for(const term of new Set(terms||[]))if(term.length>=2&&text.includes(term)&&++hits>=2)return true;
  return false;
}
export function recallTurnKey(chat,visible){
  return JSON.stringify([Array.isArray(chat)?chat.length:0,String(visible??'')]);
}
