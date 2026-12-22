// Read-only diagnostics. Missing source fields on versioned legacy rows can
// be inferred for recall; manual rows and old branches are not errors.
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object||{},key);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const sourcePattern=/^(\d+):([a-f0-9]{8})$/i;
const unsafe=new Set(['__proto__','constructor','prototype']);
const encoder=new TextEncoder();

export function inspectMemoryHealth(data,sourceAt,{trusted=false,sampleLimit=120}={}){
  const totals={active:0,manual:0,deleted:0,oldVersion:0,missingSource:0,unverifiedSource:0,invalid:0,
    inferredSource:0,duplicateGroups:0,duplicateRecords:0,orphanMetadata:0,invalidMetadata:0};
  const issues=[],groups=new Map(),keysByFloor=new Map();
  let textBytes=0;
  const sample=(kind,key,floor,group)=>{if(issues.length<sampleLimit)issues.push({kind,key:String(key).slice(0,160),floor,...(group?{group}: {})});};
  const dictionary=(value,name)=>{
    if(value===undefined)return {};
    if(object(value))return value;
    totals.invalidMetadata++;sample('invalidMetadata',name);return {};
  };
  const records=dictionary(data?.records,'records'),deleted=dictionary(data?.deletedKeys,'deletedKeys');
  const a=dictionary(data?.archiveUI,'archiveUI'),meta=dictionary(a.meta,'meta'),trash=dictionary(a.trash,'trash'),history=dictionary(a.history,'history'),undo=dictionary(data?.restoreUndoKeys,'restoreUndoKeys');
  for(const [key,row] of Object.entries(records)){
    if(typeof row?.content==='string')textBytes+=encoder.encode(row.content).length;
    if(typeof row?.title==='string')textBytes+=encoder.encode(row.title).length;
    const source=sourcePattern.exec(key),floor=source?Number(source[1]):undefined;
    if(deleted[key]===true){totals.deleted++;continue;}
    const invalid=unsafe.has(key)||!object(row)||typeof row.content!=='string'||!row.content.trim()||
      (row.title!==undefined&&typeof row.title!=='string')||
      (source?(!Number.isSafeInteger(floor)||row.sourceMessage!=null&&row.sourceMessage!==floor||
      row.sourceHash!=null&&row.sourceHash!==''&&row.sourceHash!==source[2]):
      /^\d+:/.test(key)||row.sourceMessage!=null||!!row.sourceHash);
    if(invalid){totals.invalid++;sample('invalid',key,floor);continue;}
    if(!source){totals.manual++;}
    else{
      if(!keysByFloor.has(floor))keysByFloor.set(floor,sourceAt(floor));
      const current=keysByFloor.get(floor);
      if(current!==key){
        const kind=current!=null?'oldVersion':trusted?'missingSource':'unverifiedSource';
        totals[kind]++;sample(kind,key,floor);continue;
      }
      totals.active++;
      if(row.sourceMessage==null||!row.sourceHash){totals.inferredSource++;sample('inferredSource',key,floor);}
    }
    const normalized=row.content.trim().replace(/\s+/g,' ');
    const group=groups.get(normalized)||{count:0,samples:[]};
    group.count++;if(group.samples.length<5)group.samples.push({key:String(key).slice(0,160),floor});
    groups.set(normalized,group);
  }
  for(const group of groups.values())if(group.count>1){
    totals.duplicateGroups++;totals.duplicateRecords+=group.count;
    for(const {key,floor} of group.samples)sample('duplicate',key,floor,totals.duplicateGroups);
  }
  for(const [key,value] of Object.entries(meta)){
    if(!object(value)){totals.invalidMetadata++;sample('invalidMetadata',key);continue;}
    if(![records,trash,history,deleted,undo].some(dict=>own(dict,key))){
      totals.orphanMetadata++;sample('orphanMetadata',key);
    }
  }
  for(const [key,value] of [...Object.entries(deleted),...Object.entries(undo)])if(typeof value!=='boolean'){
    totals.invalidMetadata++;sample('invalidMetadata',key);
  }
  return {totals,issues,recordCount:Object.keys(records).length,textBytes,
    trashCount:Object.keys(trash).length,historyCount:Object.values(history).reduce((sum,rows)=>sum+(Array.isArray(rows)?rows.length:0),0),trusted};
}

export function checkpointHealth(rows){
  if(!Array.isArray(rows))return {status:'unavailable'};
  const valid=rows.filter(row=>row.valid===true&&Number.isSafeInteger(row.bytes)&&row.bytes>=0);
  return {status:valid.length===rows.length?'ok':'corrupt',versions:rows.length,valid:valid.length,
    knownBytes:valid.reduce((sum,row)=>sum+row.bytes,0)};
}
export function storageHealth(estimate){
  const usage=estimate?.usage,quota=estimate?.quota;
  if(!Number.isFinite(usage)||!Number.isFinite(quota)||usage<0||quota<=0)return {status:'unavailable'};
  const ratio=usage/quota;
  return {status:ratio>=.9?'high':ratio>=.75?'warning':'ok',usage,quota,ratio};
}
