// The persisted index depends on *eligible memory projections*, not every
// raw chat edit. Only trusted non-swipe views may reuse a persisted revision.
export function createCorpusRevision(session){
  let previous,sequence=0;
  return (view,cfg)=>{
    if(view.messageRevision==null||!Number.isSafeInteger(view.scopeEpoch))return null;
    const table=view.tableRevision(), summaries=view.summaryStats().revision;
    if(!Number.isSafeInteger(table)||!Number.isSafeInteger(summaries))return null;
    // Compare exact metadata rather than a 32-bit digest. The opaque token
    // contains no story text, and stays unique across chat cache resets.
    const signature=JSON.stringify([view.scope,view.scopeEpoch,table,summaries,
      view.archive.meta,view.archive.dossier,view.archive.weavePins,
      cfg.weaveMode,cfg.weaveKinds,cfg.layers]);
    if(previous!==signature){previous=signature;sequence++;}
    return JSON.stringify([session,sequence]);
  };
}
