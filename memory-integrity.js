// Only compare snapshots with equivalent source representations.
export function sameSources(a,b) {
  if(Array.isArray(a)!==Array.isArray(b))return false;
  if(Array.isArray(a))return a.length===b.length&&a.every((m,i)=>
    m.message_id===b[i].message_id&&m.message===b[i].message&&m.is_hidden===b[i].is_hidden);
  return !!a?.source&&!!b?.source&&a.source.scope===b.source.scope&&
    a.source.revision===b.source.revision&&a.source.epoch===b.source.epoch&&
    a.source.last===b.source.last&&a.excludeFloor===b.excludeFloor;
}

// A failed scan may retry, but a different chat must never inherit its cooldown.
export function createScanRetry(clock=Date.now) {
  let scope='', failures=0, until=0;
  const select=id=>{if(id!==scope){scope=id;failures=0;until=0;}};
  return {
    ready(id){select(id);return clock()>=until;},
    fail(id){select(id);until=clock()+Math.min(30000,1000*2**Math.min(failures++,5));return failures;},
    success(id){select(id);failures=0;until=0;},
    status(id){select(id);return {failures,wait:Math.max(0,until-clock())};},
  };
}

// Read-only audit. Repeated content is merely a candidate for review;
// identical events at different floors may be legitimate.
export function auditMemory(data, sourceKeyAt) {
  const result={active:0,deleted:0,inactive:0,duplicates:[],invalid:0};
  const groups=new Map();
  for(const [key,row] of Object.entries(data.records||{})){
    if(data.deletedKeys?.[key]){result.deleted++;continue;}
    const tagged=/^(\d+):(.+)$/.exec(key);
    if(!row||typeof row.content!=='string'||!Number.isSafeInteger(row.sourceMessage)||row.sourceMessage<0||
       tagged&&(Number(tagged[1])!==row.sourceMessage||row.sourceHash&&row.sourceHash!==tagged[2])){
      result.invalid++;continue;
    }
    if(sourceKeyAt(row.sourceMessage)!==key){result.inactive++;continue;}
    result.active++;
    const normalized=row.content.trim().replace(/\s+/g,' ');
    if(!normalized)continue;
    const floors=groups.get(normalized)||[];
    floors.push(row.sourceMessage);
    groups.set(normalized,floors);
  }
  result.duplicates=[...groups.values()].filter(floors=>floors.length>1);
  return result;
}

// Build the complete patch without modifying the live variables. The caller
// verifies the chat and persists the patch through its serialized write lane.
export function planSummaryImport(data, selected, sourceKeyAt, dateFor, time = new Date().toISOString()) {
  const records={...data.records},deletedKeys={...data.deletedKeys};
  const trash={...data.archiveUI?.trash};
  const restored=new Set();
  let skipped=0;
  for(const {candidate,title,content} of selected){
    const key=candidate.key;
    if(!/^\d+:[a-f0-9]{8}$/i.test(key)||sourceKeyAt(candidate.id)!==key||
       records[key]&&!deletedKeys[key]||typeof content!=='string'||!content.trim()){
      skipped++;continue;
    }
    records[key]={...records[key],title:title||'剧情摘要',content,sourceMessage:candidate.id,
      sourceHash:key.split(':')[1],storyTime:dateFor(content),createdAt:records[key]?.createdAt||time};
    delete deletedKeys[key];
    delete trash[key];
    restored.add(key);
  }
  return {records,deletedKeys,archiveUI:{...data.archiveUI,trash},restored,skipped};
}

// Preserve an in-session review on a failed dialog or write without mixing chats.
// A later source check still decides whether the candidate is valid.
export async function recoverReview(candidate, { run, current, defer, report }) {
  try {
    return await run(candidate);
  } catch (error) {
    if (current(candidate)) defer(candidate);
    report(error);
    return false;
  }
}
