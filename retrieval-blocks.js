import { lastItem } from './compat.js';
import { lexicalTokens } from './hybrid.js?v=4.8.11';

export const RETRIEVAL_BLOCK_DOCS = 128;
export const RETRIEVAL_BLOCK_CHARS = 65536;
export const RETRIEVAL_COMPACT_BYTES = 4 * 1024 * 1024;
// Only use an explicit browser estimate; missing/invalid hints keep the standard profile.
export function retrievalBudget(deviceMemory=globalThis.navigator?.deviceMemory){
  const low=Number.isFinite(deviceMemory)&&deviceMemory>0&&deviceMemory<=2;
  return low?{profile:'low',compactBytes:1024*1024,bagBytes:512*1024,bagDocs:128}:
    {profile:'standard',compactBytes:RETRIEVAL_COMPACT_BYTES,bagBytes:2*1024*1024,bagDocs:512};
}
export const RETRIEVAL_MAX_PAGES = 16384;
export const RETRIEVAL_MAX_CANDIDATES = 1024;
export const yieldRetrieval = () => new Promise(resolve => setTimeout(resolve, 0));

export function projectionSize({ id, search }) {
  return id.length + search.length;
}

// Hash is only a resynchronization hint, never a content or identity proof.
export function pageAnchor(id){
  let hash=2166136261;
  for(let i=0;i<id.length;i++)hash=Math.imul(hash^id.charCodeAt(i),16777619);
  return hash>>>0;
}

// Legacy manifests reference the physical slot by logical ordinal.
export function pageReference(value, ordinal){
  if(typeof value==='string'&&value)return {owner:value,slot:ordinal};
  if(value&&typeof value.owner==='string'&&value.owner&&Number.isInteger(value.slot)&&
      value.slot>=0&&value.slot<RETRIEVAL_MAX_PAGES&&Number.isInteger(value.anchor)&&value.anchor>=0&&value.anchor<=0xffffffff)
    return {owner:value.owner,slot:value.slot,anchor:value.anchor};
  return null;
}
export const pageKey=ref=>JSON.stringify([ref.owner,ref.slot]);
export function obsoletePages(previous,next){
  const retained=new Set(next.map(pageReference).filter(Boolean).map(pageKey));
  return previous.map(pageReference).filter(ref=>ref&&!retained.has(pageKey(ref)));
}

export async function* documentBlocks(source, check, {stable=false}={}) {
  let block = [], chars = 0;
  for await (const value of source) {
    for (const { id, search } of Array.isArray(value) ? value : [value]) {
      if (typeof id !== 'string' || typeof search !== 'string') throw Error('无效检索文档');
      const doc = { id, search }, length = projectionSize(doc);
      if (block.length && (block.length >= RETRIEVAL_BLOCK_DOCS || chars + length > RETRIEVAL_BLOCK_CHARS || (stable&&pageAnchor(id)%64===0))) {
        check();
        yield block;
        block = [];
        chars = 0;
      }
      block.push(doc);
      chars += length;
    }
  }
  check();
  if (block.length) yield block;
}

export const queryTerms = query => [...new Set(lexicalTokens(query))];

// One scope, exact text identity, bounded estimated memory. Never keep partial oversized bags.
export function createBagCache({maxBytes=2*1024*1024,maxDocs=512}={}) {
  const entries=new Map();
  let scope,bytes=0,hits=0;
  function remove(id){const entry=entries.get(id);if(entry){bytes-=entry.bytes;entries.delete(id);}}
  function clear(){entries.clear();bytes=0;scope=undefined;}
  return {
    activate(next){if(scope!==next){clear();scope=next;}},
    clear,
    get(doc){
      const entry=entries.get(doc.id);
      if(!entry)return;
      if(entry.bag.search!==doc.search){remove(doc.id);return;}
      entries.delete(doc.id);entries.set(doc.id,entry);hits++;return entry.bag;
    },
    set(bag){
      remove(bag.id);
      if(projectionSize(bag)>RETRIEVAL_BLOCK_CHARS)return;
      let size=128+2*projectionSize(bag);
      for(const term of bag.f.keys())size+=64+2*term.length;
      if(size>maxBytes||maxDocs<1)return;
      while(entries.size&&(entries.size>=maxDocs||bytes+size>maxBytes))remove(entries.keys().next().value);
      entries.set(bag.id,{bag,bytes:size});bytes+=size;
    },
    metrics:()=>({documents:entries.size,bytes,hits}),
  };
}

export async function readBags(block, previous = [], terms = [], check = () => {}, cache) {
  const cached = new Map(previous.map(doc => [doc.id, doc]));
  const bags = [];
  for (const doc of block) {
    const oversized = projectionSize(doc) > RETRIEVAL_BLOCK_CHARS;
    const prior = oversized ? undefined : (cache?.get(doc) || cached.get(doc.id));
    if (prior?.search === doc.search && prior.f instanceof Map && Number.isSafeInteger(prior.n)) {
      bags.push(prior);
      continue;
    }
    const needed = oversized ? new Set(terms) : null;
    const f = new Map();
    let n = 0;
    for (const term of lexicalTokens(doc.search)) {
      if (!needed || needed.has(term)) f.set(term, (f.get(term) || 0) + 1);
      n++;
      if (oversized && n % 4096 === 0) {
        await yieldRetrieval();
        check();
      }
    }
    const bag={ ...doc, f, n };
    if(!oversized)cache?.set(bag);
    bags.push(bag);
  }
  return bags;
}

export function corpusStats(terms) {
  return { documents: 0, tokens: 0, frequency: terms.map(() => 0) };
}

export function addStats(stats, next) {
  stats.documents += next.documents;
  stats.tokens += next.tokens;
  for (let i = 0; i < stats.frequency.length; i++) stats.frequency[i] += next.frequency[i];
}

export function blockStats(bags, terms) {
  const stats = corpusStats(terms);
  stats.documents = bags.length;
  for (const { f, n } of bags) {
    stats.tokens += n;
    for (let i = 0; i < terms.length; i++) if (f.has(terms[i])) stats.frequency[i]++;
  }
  return stats;
}

export function blockScorer(terms, stats) {
  const avg = stats.tokens / Math.max(1, stats.documents) || 1;
  const inverse = stats.frequency.map(df => Math.log(1 + (stats.documents - df + .5) / (df + .5)));
  return ({ f, n }) => {
    let score = 0;
    for (let i = 0; i < terms.length; i++) {
      const count = f.get(terms[i]);
      if (count) score += inverse[i] * count * 2.2 / (count + 1.2 * (.25 + .75 * n / avg));
    }
    return score;
  };
}

export function topCandidates(limit) {
  const matches = [];
  const capacity = Math.max(1, Math.min(RETRIEVAL_MAX_CANDIDATES, Math.floor(limit) || 1));
  return {
    matches,
    add(id, score) {
      if (!(score > 0) || (matches.length === capacity && score <= lastItem(matches).score)) return;
      let left = 0, right = matches.length;
      while (left < right) {
        const middle = (left + right) >>> 1;
        if (matches[middle].score < score) right = middle;
        else left = middle + 1;
      }
      matches.splice(left, 0, { id, score });
      if (matches.length > capacity) matches.pop();
    },
  };
}

export async function streamScores(source, query, check, consume, onBlock, {
  maxBytes=RETRIEVAL_COMPACT_BYTES,onMetrics,
}={}) {
  const terms = queryTerms(query);
  const stats = corpusStats(terms);
  let retained=terms.length?[]:null, bytes=0, peakBytes=0;
  const pause=async()=>{if(onBlock)await onBlock();else await yieldRetrieval();check();};
  async function visit(callback) {
    for await (const block of documentBlocks(source(), check)) {
      const bags = await readBags(block, [], terms, check);
      callback(bags);
      await pause();
    }
  }
  await visit(bags=>{
    addStats(stats,blockStats(bags,terms));
    if(!retained)return;
    for(const {id,n,f} of bags){
      const pairs=[];
      let size=96+id.length*2;
      for(let i=0;i<terms.length;i++) {
        const count=f.get(terms[i]);
        if(count){size+=16;if(bytes+size>maxBytes)break;pairs.push(i,count);}
      }
      if(bytes+size>maxBytes){retained=null;bytes=0;break;}
      retained.push({id,n,pairs});bytes+=size;peakBytes=Math.max(peakBytes,bytes);
    }
  });
  let passes=1;
  if (terms.length) {
    if(retained){
      const avg=stats.tokens/Math.max(1,stats.documents)||1;
      const inverse=stats.frequency.map(df=>Math.log(1+(stats.documents-df+.5)/(df+.5)));
      for(let i=0;i<retained.length;i++){
        const {id,n,pairs}=retained[i];
        let score=0;
        for(let j=0;j<pairs.length;j+=2){
          const count=pairs[j+1];
          score+=inverse[pairs[j]]*count*2.2/(count+1.2*(.25+.75*n/avg));
        }
        consume(id,score);
        if((i+1)%RETRIEVAL_BLOCK_DOCS===0)await pause();
      }
    }else{
      passes=2;
      const score=blockScorer(terms,stats);
      await visit(bags=>{for(const bag of bags)consume(bag.id,score(bag));});
    }
  }
  check();
  onMetrics?.({documents:stats.documents,passes,peakBytes});
  return stats.documents;
}
