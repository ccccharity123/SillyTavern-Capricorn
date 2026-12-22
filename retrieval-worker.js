import {
  RETRIEVAL_BLOCK_CHARS, RETRIEVAL_BLOCK_DOCS, RETRIEVAL_MAX_PAGES,
  addStats, blockScorer, blockStats, corpusStats, createBagCache, pageAnchor, pageKey, pageReference, projectionSize, queryTerms, readBags, retrievalBudget, topCandidates,
} from './retrieval-blocks.js?v=4.8.0-rc.24';
import { createShardStore } from './shard-store.js?v=4.8.0-rc.24';

function validPage(bags) {
  if (!Array.isArray(bags)||!bags.length||bags.length>RETRIEVAL_BLOCK_DOCS) return false;
  const ids=new Set();let chars=0;
  for(const bag of bags){
    if(!bag||typeof bag.id!=='string'||typeof bag.search!=='string'||ids.has(bag.id)||
       !(bag.f instanceof Map)||!Number.isSafeInteger(bag.n)||bag.n<0)return false;
    ids.add(bag.id);chars+=projectionSize(bag);
    let sum=0;
    for(const [term,count] of bag.f){
      if(typeof term!=='string'||!Number.isSafeInteger(count)||count<=0)return false;
      sum+=count;
    }
    if(sum!==bag.n||chars>RETRIEVAL_BLOCK_CHARS)return false;
  }
  return true;
}
const invalidSnapshot=()=>({invalid:true});
function validSnapshot(snapshot){
  if(!Array.isArray(snapshot.pages)||snapshot.pages.length>RETRIEVAL_MAX_PAGES||
     typeof snapshot.generation!=='string'||!snapshot.generation||
     !Number.isSafeInteger(snapshot.documents)||snapshot.documents<snapshot.pages.length||
     snapshot.documents>snapshot.pages.length*RETRIEVAL_BLOCK_DOCS)return false;
  const refs=Array.from(snapshot.pages,pageReference);
  return refs.every(Boolean)&&new Set(refs.map(pageKey)).size===refs.length;
}
function validDirectoryEntry(entry,snapshot){
  return !!entry&&Number.isSafeInteger(entry.df)&&entry.df>0&&entry.df<=snapshot.documents&&
    Array.isArray(entry.pages)&&entry.pages.length>0&&entry.pages.length<=entry.df&&
    Array.from(entry.pages).every((ordinal,i)=>Number.isSafeInteger(ordinal)&&ordinal>=0&&ordinal<snapshot.pages.length&&
      (i===0||ordinal>entry.pages[i-1]));
}

function validateBlock(block) {
  if (!Array.isArray(block) || !block.length || block.length > RETRIEVAL_BLOCK_DOCS ||
      block.reduce((sum, doc) => sum + projectionSize(doc), 0) > RETRIEVAL_BLOCK_CHARS) {
    throw Error('检索块超过工作集预算');
  }
}

export function createRetrievalWorker(store = createShardStore(), progress = () => {}) {
  let staging;
  const budget=retrievalBudget();
  const transient=createBagCache({maxBytes:budget.bagBytes,maxDocs:budget.bagDocs});
  const same = (bags, block) => bags.length === block.length &&
    bags.every((bag, index) => bag.id === block[index].id && bag.search === block[index].search);

  async function readPage(scope,value,ordinal){
    const ref=pageReference(value,ordinal);
    if(!ref)return null;
    const page=await store.read(scope,ref.owner,ref.slot);
    if(page===false)return false;
    if(!validPage(page)||ref.anchor!==undefined&&pageAnchor(page[0].id)!==ref.anchor)return null;
    return page;
  }

  // Bounded term-to-page directory; derived data only, older snapshots remain readable.
  const DIRECTORY_LIMIT = 300000;
  function indexPage(snapshot, bags, ordinal) {
    if (!snapshot.directory) return;
    const counts = new Map();
    for (const bag of bags) {
      snapshot.tokens += bag.n;
      for (const term of bag.f.keys()) counts.set(term, (counts.get(term) || 0) + 1);
    }
    for (const [term, df] of counts) {
      if (++snapshot.directorySize > DIRECTORY_LIMIT) { snapshot.directory = null; return; }
      let entry = snapshot.directory.get(term);
      if (!entry) snapshot.directory.set(term, entry = { df: 0, pages: [] });
      entry.df += df;
      entry.pages.push(ordinal);
    }
  }

  // Explicit read-only audit: all pages, not just pages hit by a query.
  // Reconstruct the bounded directory to detect missing as well as malformed entries.
  async function inspect({id,scope,revision}){
    const snapshot=await store.active(scope);
    if(snapshot===false)return {status:'unavailable'};
    if(snapshot==null)return {status:'absent'};
    if(!validSnapshot(snapshot))return {status:'corrupt',reason:'manifest'};
    const stale=revision!=null&&snapshot.revision!==revision;
    const reconstructed={directory:new Map(),directorySize:0,tokens:0};
    let documents=0;
    const finish=async result=>{
      const latest=await store.active(scope);
      return latest===false?{status:'unavailable'}:latest?.generation!==snapshot.generation?{status:'changed'}:result;
    };
    for(const [ordinal,owner] of snapshot.pages.entries()){
      const page=await readPage(scope,owner,ordinal);
      if(page===false)return {status:'unavailable'};
      if(!page)return finish({status:'corrupt',reason:'page',page:ordinal+1});
      documents+=page.length;indexPage(reconstructed,page,ordinal);
      if(ordinal%8===0)progress(id);
    }
    if(documents!==snapshot.documents)return finish({status:'corrupt',reason:'count'});
    // Directory-free legacy snapshots are supported by full-scan recall.
    if(snapshot.directory!=null){
      if(!(snapshot.directory instanceof Map)||!reconstructed.directory||
        snapshot.tokens!==reconstructed.tokens||snapshot.directory.size!==reconstructed.directory.size)
        return finish({status:'corrupt',reason:'directory'});
      for(const [term,expected] of reconstructed.directory){
        const actual=snapshot.directory.get(term);
        if(!validDirectoryEntry(actual,snapshot)||actual.df!==expected.df||
          actual.pages.length!==expected.pages.length||actual.pages.some((p,i)=>p!==expected.pages[i]))
          return finish({status:'corrupt',reason:'directory'});
      }
    }
    return finish({status:stale?'stale':revision==null?'unverified':'ok',documents,pages:snapshot.pages.length});
  }

  async function top({ id, scope, revision, query, limit }) {
    const snapshot = await store.active(scope);
    if (!snapshot || snapshot.revision !== revision) return null;
    if(!validSnapshot(snapshot))return invalidSnapshot();
    const terms = queryTerms(query);
    const matches = topCandidates(limit);
    if (terms.length) {
      const stats = corpusStats(terms);
      async function visit(consume) {
        for (const [ordinal, owner] of snapshot.pages.entries()) {
          const page = await readPage(scope, owner, ordinal);
          if (!page) return false;
          consume(page);
          if (ordinal % 16 === 0) progress(id);
        }
        return true;
      }
      if (snapshot.directory instanceof Map) {
        if(!Number.isSafeInteger(snapshot.tokens)||snapshot.tokens<0)return invalidSnapshot();
        stats.documents = snapshot.documents;
        stats.tokens = snapshot.tokens;
        const ordinals = new Set();
        for(const [i,term] of terms.entries()){
          if(!snapshot.directory.has(term))continue;
          const entry=snapshot.directory.get(term);
          if(!validDirectoryEntry(entry,snapshot))return invalidSnapshot();
          stats.frequency[i]=entry.df;
          for(const ordinal of entry.pages)ordinals.add(ordinal);
        }
        const score = blockScorer(terms, stats);
        for (const ordinal of [...ordinals].sort((a,b) => a-b)) {
          const page = await readPage(scope, snapshot.pages[ordinal], ordinal);
          if (!page) return invalidSnapshot();
          for (const bag of page) matches.add(bag.id, score(bag));
          progress(id);
        }
      } else {
      if (!await visit(page => addStats(stats, blockStats(page, terms))) ||
          stats.documents !== snapshot.documents) return invalidSnapshot();
      const score = blockScorer(terms, stats);
      if (!await visit(page => {
        for (const bag of page) matches.add(bag.id, score(bag));
      })) return invalidSnapshot();
      }
      if ((await store.active(scope))?.generation !== snapshot.generation) return null;
    }
    return { matches: matches.matches, documents: snapshot.documents, revision };
  }

  return async function receive(message) {
    const { type, scope, generation, block, revision } = message;
    switch (type) {
      case 'inspect':
        return inspect(message);
      case 'top':
        transient.clear();
        return top(message);
      case 'begin': {
        transient.clear();
        const previous = await store.stage(scope, generation);
        if (previous === false) return false;
        const anchors=new Map();
        const prior=previous&&validSnapshot(previous)?previous:null;
        for(const [ordinal,value] of (prior?.pages||[]).entries()){
          const ref=pageReference(value,ordinal);
          if(ref.anchor!==undefined)anchors.set(ref.anchor,anchors.has(ref.anchor)?null:ordinal);
        }
        staging = { scope, generation, previous:prior, anchors, used:new Set(), snapshot: { revision, generation, pages: [], documents: 0, tokens: 0, directory: new Map(), directorySize: 0 } };
        return true;
      }
      case 'page': {
        validateBlock(block);
        if (staging?.scope !== scope || staging.generation !== generation) return false;
        const { previous, snapshot, anchors, used } = staging;
        const ordinal = snapshot.pages.length;
        if (ordinal >= RETRIEVAL_MAX_PAGES) return false;
        const anchor=pageAnchor(block[0].id);
        const candidates=[...new Set([anchors.get(anchor),ordinal])].filter(i=>Number.isInteger(i)&&i<previous?.pages.length);
        let prior=[];
        for(const index of candidates){
          const value=previous.pages[index],ref=pageReference(value,index);
          if(used.has(pageKey(ref)))continue;
          const saved=await readPage(scope,value,index);
          if(!saved)continue;
          if(same(saved,block)){
            indexPage(snapshot,saved,ordinal);
            snapshot.pages.push({...ref,anchor});used.add(pageKey(ref));
            snapshot.documents+=block.length;
            return index===ordinal?{reused:true}:{reused:true,moved:true};
          }
          if(!prior.length)prior=saved;
        }
        const bags = await readBags(block, prior);
        if (!await store.write(scope, generation, ordinal, bags)) return false;
        indexPage(snapshot, bags, ordinal);
        snapshot.pages.push({owner:generation,slot:ordinal,anchor});
        snapshot.documents += block.length;
        return { reused: false };
      }
      case 'commit': {
        if (staging?.scope !== scope || staging.generation !== generation) return false;
        const { snapshot } = staging;
        if (!await store.publish(scope, generation, snapshot)) return false;
        staging = null;
        return { documents: snapshot.documents, blocks: snapshot.pages.length, revision: snapshot.revision };
      }
      case 'abandon':
        if (staging?.scope === scope && staging.generation === generation) staging = null;
        return store.abandon(scope, generation);
      case 'stats':
      case 'scores': {
        validateBlock(block);
        transient.activate(scope);
        const bags=await readBags(block, [], message.terms, undefined, transient);
        if (type === 'stats') return blockStats(bags, message.terms);
        return bags.map(blockScorer(message.terms, message.stats));
      }
      case 'release':
        // Keep bounded complete bags for the next query in this scope.
        return true;
      default:
        throw Error('未知检索操作');
    }
  };
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  const receive = createRetrievalWorker(undefined, id => self.postMessage({ id, progress: true }));
  let chain = Promise.resolve();
  self.onmessage = ({ data }) => {
    chain = chain.then(async () => {
      try { self.postMessage({ id: data.id, result: await receive(data) }); }
      catch (error) { self.postMessage({ id: data.id, error: String(error) }); }
    });
  };
}
