import {mountMemoryVisuals} from './memory-visuals.js?v=4.8.11';
import {retainEcho,recallTurnKey} from './memory-lifecycle.js?v=4.8.0-rc.22';
import {plotStageEvidenceActive} from './plot-stage.js?v=4.8.11';
import {worldEvidenceActive} from './world-state.js?v=4.8.11';
import {agendaEvidenceActive} from './agenda-recall.js?v=4.8.11';
import {locateHistory} from './history-recall.js?v=4.8.11';
import {inspectMemoryHealth,checkpointHealth,storageHealth} from './memory-health.js?v=4.8.0-rc.16';
import {createCheckpointThrottle} from './memory-checkpoints.js?v=4.8.0-rc.15';
import {createCorpusRevision} from './corpus-revision.js?v=4.8.0-rc.13';
import {buildCastNetwork,castFocus,castLine} from './cast-network.js?v=4.8.0-rc.20';
import {createImportanceIndex,summaryImportance,priorityModes} from './memory-priority.js?v=4.8.0-rc.22';
import {reviewContinuity,updateConflictReview} from './continuity.js?v=4.8.11';
import {causalGraph,causalEvidenceActive} from './causal-recall.js?v=4.8.0-rc.21';
import {chapterGroups} from './layers.js?v=4.8.0-rc.13';
import {storyTimeLabel,timelineOrder,parseStoryDate} from './story-calendar.js?v=4.8.11';
import { sameSources, createScanRetry, planSummaryImport, recoverReview } from './memory-integrity.js?v=4.8.0-rc.11';
import {createReviewCheckpoint,recoverReviewCheckpoints} from './review-checkpoint.js?v=4.8.0-rc.12';
import { trashBatch, availableBatches, recoverBatch } from './archive-batches.js';
import { extractSummary, summaryTitle } from './legacy-content.js?v=4.8.11';
import { hasOwn } from './compat.js';
import { icon } from './icons.js';
import { uiAlert, uiConfirm, uiPrompt, uiToast } from './ui-dialog.js';
import { mountSelects } from './ui-select.js';
import {boundedRecall,RecallTimeout} from './recall-deadline.js?v=4.8.0-rc.23';
import {createVectorHealth} from './vector-health.js?v=4.8.11';
import {createVectorCredentials,credentialScope} from './vector-credentials.js?v=4.8.11';
import {diagnoseVector} from './vector-diagnostic.js?v=4.8.11';
import {memoryOverview} from './memory-settings-view.js?v=4.8.11';
import {createVectorLane} from './vector-lane.js';
import {createMigration,embedBatch,vectorScope} from './migration.js?v=4.8.11';
import {createVectorStore} from './vector-store.js';
import {routeMemoryFromStats} from './memory-route.js?v=4.8.0-rc.13';
import {createMemoryData} from './memory-data.js?v=4.8.11';
import {createMessageCatalog} from './message-catalog.js?v=4.8.0-rc.16';
import {appendMemoryProvenance} from './memory-provenance.js';
import {sceneQuery} from './scene.js?v=4.8.11';
import {searchMemory, searchMemoryTop} from './recall-search.js?v=4.8.11';
import {createDocumentCorpus, shardThreshold} from './memory-documents.js?v=4.8.11';
import {maintenancePriority} from './scheduler.js';
import {createLexicalStore} from './lexical-store.js';
import {createVector} from './vector.js';
import {hybrid,planHybridBudget,buildDocs,cost,createSummaryDocCache,createEntityDocCache} from './hybrid.js?v=4.8.11';
import {createRetrieval} from './retrieval-client.js?v=4.8.11';
import {unified} from './unified.js?v=4.8.11';
import {knowledgeEvidenceActive,retrieve,kinds} from './weave.js?v=4.8.11';
import {table,traces,fuzzy} from './traces.js?v=4.8.11';
import { createDossier } from './dossier.js?v=4.8.11';
import { memoryBackupSnapshot, restoreMemoryBackup, undoMemoryRestore } from './backup.js?v=4.8.0-rc.14';
import {createMemoryRestoreJournal,suppressUndoneProjection} from './memory-restore-journal.js?v=4.8.0-rc.14';
import { viewpointName, speakingCharacter, speakerIdentity, unambiguousViewpoint, recallViewpoint, recallPublicKnowledge } from './viewpoint.js?v=4.8.11';
// A previously linked 拾忆 book can be removed outside the extension while its mount remains.
// Only an explicit not-found result is safe to treat as a stale reference.
const missingWorldbook = error => /未能找到世界书|找不到世界书|世界书不存在|worldbook[^\\n]{0,80}(?:not found|does not exist)|(?:not found|does not exist)[^\\n]{0,80}worldbook/i.test(String(error?.message ?? error));
const isManagedEntry=e=>typeof e.extra?.shiyi_key==='string'||
  (typeof e.extra?.shiyi_owner==='string'&&typeof e.extra?.shiyi_chat==='string');

async function readWorldbook(api,check,name,id){
  const entries=await api('getWorldbook',name);
  check(id);
  if(!Array.isArray(entries))throw Error(`无法读取世界书「${name}」`);
  return entries;
}
async function writeWorldbook(api,check,name,id,update){
  await api('updateWorldbookWith',name,all=>{check(id);return all.map(update);});
  check(id);
}

async function syncWorldbookMounts(api,check,id,target){
  check(id);
  const global=api('getGlobalWorldbookNames');
  if(!Array.isArray(global))throw Error('无法读取全局世界书挂载');
  const local=id?api('getChatWorldbookName','current'):null;
  const remove=new Set();
  for(const name of new Set([...global,local])){
    // Legacy books use 拾忆｜; card-based books use the character name + 记忆.
    // Never unmount by title alone: inspect entries and only disable records owned by 拾忆.
    if(typeof name!=='string'||(!name.startsWith('拾忆｜')&&!name.endsWith('记忆'))||name===target)continue;
    let entries;
    try { entries=await readWorldbook(api,check,name,id); }
    catch (error) {
      if (!missingWorldbook(error)) throw error;
      // Only prune dangling 拾忆 mounts; never remove or modify unrelated worldbooks.
      // For legacy names the prefix itself identifies this extension. Card-name
      // suffixes can belong to users, so do not remove an unreadable one blindly.
      if(name.startsWith('拾忆｜'))remove.add(name);
      continue;
    }
    const managed=entries.filter(isManagedEntry);
    if(!managed.length)continue;
    if(managed.some(e=>e.enabled)){
      await writeWorldbook(api,check,name,id,e=>isManagedEntry(e)?{...e,enabled:false}:e);
      if((await readWorldbook(api,check,name,id)).some(e=>isManagedEntry(e)&&e.enabled))throw Error('拾忆旧世界书条目未成功停用');
    }
    if(managed.length===entries.length)remove.add(name);
  }
  if(remove.has(local)){
    await api('rebindChatWorldbook','current',null);
    check(id);
    if(api('getChatWorldbookName','current')===local)throw Error('拾忆聊天世界书未成功停用');
  }
  const keep=global.filter(name=>!remove.has(name)&&!(name===target&&name===local));
  if(target&&!keep.includes(target)&&local!==target)keep.push(target);
  if(keep.length!==global.length||keep.some((name,i)=>name!==global[i])){
    check(id);
    if(JSON.stringify(api('getGlobalWorldbookNames'))!==JSON.stringify(global))throw Error('全局世界书挂载已变化，请重试');
    await api('rebindGlobalWorldbooks',keep);
    check(id);
    if(JSON.stringify(api('getGlobalWorldbookNames'))!==JSON.stringify(keep))throw Error('拾忆全局世界书挂载未完成');
  }
}

function helperApi(local,host){
  return (name,...args)=>{
    for(const source of [local,local.TavernHelper,host,host.TavernHelper]){
      if(typeof source?.[name]==='function')return source[name](...args);
    }
    throw Error('缺少酒馆助手 API：'+name);
  };
}

export async function detachDisabledMemory(shared){
  const scope=()=>shared.scope();
  const id=scope();
  window.SillyTavern?.getContext?.().setExtensionPrompt?.('capricorn_weave','',1,4,false,0);
  const checkScope=expected=>{if(scope()!==expected)throw Error('聊天已切换，请重试');};
  return syncWorldbookMounts(helperApi(window,window),checkScope,id,null);
}

export async function startMemory(shared) {
  'use strict';
  // 酒馆助手脚本运行于独立 iframe；界面必须挂载到父级酒馆页面。
  let hostWindow=window, hostDocument=document;
  try { if (window.parent && window.parent !== window && window.parent.document?.body) { hostWindow=window.parent; hostDocument=window.parent.document; } } catch(e) { console.warn('[拾忆] 无法访问父页面',e); }
  const KEY = '__shiyi_v03_instance__';
  if (hostWindow[KEY]?.destroy) hostWindow[KEY].destroy();
  const state = { busy:false, open:false, queue:[], seen:new Set(), deferred:new Map(), stability:new Map(), current:'', root:null, style:null, disposed:false };
  hostWindow[KEY] = state;
  const $ = (s,root=hostDocument)=>root?.querySelector(s);
  const drafts=createReviewCheckpoint(()=>hostWindow.localStorage);
  const restoreJournal=createMemoryRestoreJournal(()=>hostWindow.localStorage);
  let draftStatus='等待聊天',draftRestoreVersion,flushReviewDraft;
  function persistReview(candidate){
    const ok=drafts.save(candidate);
    draftStatus=ok?'本地检查点已保存':'本地检查点保存失败（当前会话仍保留）';
    return ok;
  }
  function removeReview(candidate){
    if(!drafts.remove(candidate.chat,candidate.key))draftStatus='检查点清理失败（已归档或拒绝项不会自动恢复）';
  }
  const flushDraft=()=>flushReviewDraft?.();
  hostWindow.addEventListener?.('pagehide',flushDraft);

  const api = helperApi(window,hostWindow);
  const credentials=createVectorCredentials(hostWindow);const vectorLane=createVectorLane();const vectorStore=createVectorStore();const vectorHealth=createVectorHealth(embedBatch);const vector=createVector(vectorStore,vectorLane,()=>Date.now(),vectorHealth.request);const migration=createMigration(vectorStore,vectorHealth.request,()=>Date.now(),vectorLane);let migrationRevision=-1,migrationTexts=[],migrationTextSet=new Set(),migrationScope="";const lexicalStore=createLexicalStore();const retrieval=createRetrieval();
  const settingsDefault={start:'<summary>',end:'</summary>',keep:5,storyYear:'',weaveMode:'smart',weaveBudget:3000,weaveKinds:kinds,summaryMode:'unified',engine:'hybrid',adaptive:false,autoHide:false,layers:true,vectorEnabled:false,vectorMigration:false,vectorUrl:'',vectorModel:'',modeAdvice:true};
  const vars=()=>api('getVariables',{type:'chat'})||{};
  const saveVars=patch=>api('replaceVariables',{...vars(),shiyi_v01:patch},{type:'chat'});
  const blocked=key=>!!vars().shiyi_v01?.deletedKeys?.[key];
  const markDeleted=(id,keys)=>serial(async()=>{
    check(id);
    for(const key of keys)currentSource(Number(key.split(':')[0]),key);
    const d=vars().shiyi_v01||{};
    await saveVars({...d,deletedKeys:{...d.deletedKeys,...Object.fromEntries(keys.map(k=>[k,true]))}});
    check(id);
    if(keys.some(key=>!blocked(key)))throw Error('摘要拒绝标记未保存，请重试');
    changed();
  });
  let archiveRevision=0, projectedRevision='', archiveCheckedScope='', persistedTableScope='', persistedTableRevision;
  const changed=()=>{archiveRevision++;state.onChange?.();};
  const archive=()=>vars().shiyi_v01?.archiveUI||{};
  const promptKey='capricorn_weave';
  const viewpoints=new Map();
  function activeViewpoint(id,type){
    if(!id||identity()!==id)return '';
    const speaker=speakerIdentity(context(),type);
    return speaker&&viewpoints.get(id)?.key===speaker.key?speaker.name:'';
  }
  function setViewpoint(id,name){
    check(id);
    if(typeof name!=='string')throw Error('请提供准确角色名');
    const expected=viewpointName(name);
    if(name.trim()&&(!expected||expected!==speakingCharacter(context())))throw Error('角色视角仅支持角色名匹配的当前单聊');
    const speaker=expected?speakerIdentity(context()):null;
    if(expected&&!speaker)throw Error('无法确认当前角色卡');
    if(viewpoints.get(id)?.key===speaker?.key)return;
    if(speaker)viewpoints.set(id,speaker);else viewpoints.delete(id);
    if(state.weaveResultScope===id&&state.weaveResult?.viewpoint)state.weaveResult=null;
    if(generation)invalidateGeneration();
  }
  let generation=null;
  const invalidateGeneration=()=>{
    generation=null;
    if (!state.disposed) context().setExtensionPrompt?.(promptKey,'',1,4,false,0);
  };
  const memoryData = createMemoryData(hash);
  const readMemory = (messages = getMessageSource()) => memoryData.read({
    ...chatIdentity(), ...(Array.isArray(messages)?{messages}:messages), data: vars().shiyi_v01,
  });
  function ledger(view = readMemory()) {
    const id = view.scope;
    check(id);
    const result = view.ledger();
    if(result.revision!==undefined&&persistedTableScope===id&&persistedTableRevision===result.revision)return result;
    const next = { rows: result.rows, entities: result.entities };
    if (JSON.stringify(vars().shiyi_v01?.weave || {}) !== JSON.stringify(next)) {
      check(id);
      saveVars({ ...vars().shiyi_v01, weave: next });
    }
    if(result.revision!==undefined){persistedTableScope=id;persistedTableRevision=result.revision;}
    return result;
  }
  const autoDossier=()=>ledger().entities;
  const summaryCache=createSummaryDocCache(),entityCache=createEntityDocCache();let summaryScope='',importanceMemo,castMemo;
  const indexSession=globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`;
  const indexRevision=createCorpusRevision(indexSession);
  function recallInputs(chat,view,rows,cfg,budget){
    const l=view.ledger(), a=view.archive;
    const entities=view.activeDossiers(rows);
    const visible=sceneQuery(chat,[]).query;
    const options={mode:cfg.weaveMode,budget,pins:a.weavePins||[],categories:cfg.weaveKinds||kinds,meta:a.meta||{},adaptive:cfg.adaptive,layers:cfg.layers,visible};
    if(cfg.summaryMode==='legacy'||cfg.engine!=='hybrid')return {l,entities,visible,options};
    // Manual overrides are not allowed to provide graph edges.
    const current=new Set(entities);
    options.causalRows=l.rows;
    options.causalEntities=l.entities.filter(row=>current.has(row));
    options.conflictReviewed=a.conflictReviewed||[];
    if(['smart','deep'].includes(cfg.weaveMode)){
      const revision=indexRevision(view,cfg);
      if(revision!==null&&importanceMemo?.revision===revision)options.importance=importanceMemo.index;
      else{
        options.importance=createImportanceIndex(rows,options.causalEntities,l.rows,options.categories);
        importanceMemo=revision===null?undefined:{revision,index:options.importance};
      }
      if(revision!==null&&castMemo?.revision===revision)options.castNetwork=castMemo.network;
      else{
        options.castNetwork=buildCastNetwork(options.causalEntities,l.rows);
        castMemo=revision===null?undefined:{revision,network:options.castNetwork};
      }
    }else {importanceMemo=undefined;castMemo=undefined;}
    if(Object.keys(rows).length+entities.length>=shardThreshold||view.summaryStats().estimate>=1024*1024){
      return {l,entities,visible,options,corpus:createDocumentCorpus(rows,entities,options)};
    }
    const scope=identity();if(summaryScope!==scope){summaryScope=scope;summaryCache.clear();entityCache.clear();}
    const docs=buildDocs(rows,entities,{...options,summaryCache,entityCache});
    return {l,entities,visible,options,docs};
  }
  async function recallForGeneration(chat,view,rows,cfg,scope,guard,budget,verifySources,type){
    if(budget===0)return {content:'',selected:[],summaries:[],estimate:0};
    const {l,entities,visible,options,docs,corpus}=recallInputs(chat,view,rows,cfg,budget);
    if(cfg.summaryMode==='legacy')return retrieve(entities,visible,options);
    if(cfg.engine!=='hybrid')return unified(rows,entities,visible,options);
    const scene=sceneQuery(chat,corpus?corpus.sceneEntities():docs);
    if(options.castNetwork){
      const focus=castFocus(options.castNetwork,scene.primary);
      scene.castQuery=scene.cue&&!focus.ids.size&&!focus.ambiguous.size?scene.context:scene.primary;
    }
    const revision=corpus?indexRevision(view,cfg):null;
    const recall=corpus?await searchMemoryTop(scene,async query=>{
      verifySources();
      const invalidBefore=retrieval.metrics().invalidSnapshots;
      let ranked=revision&&await retrieval.top(query,scope,revision,192,guard);
      if(retrieval.metrics().invalidSnapshots!==invalidBefore||!ranked&&revision&&revision===warmCorpusRevision){
        warmKey='';warmCorpusRevision=null;warmRetryAt=0;warmStatus='索引不可用，等待重新预热';
      }else if(!ranked&&revision){
        // An external edit can change the corpus without touching our archive counter.
        warmKey='';
      }
      if(!ranked)ranked=await retrieval.topBlocks(corpus.documents,query,192,guard);
      return ranked.matches.flatMap(({id,score})=>{
        const doc=corpus.resolve(id);
        return doc?[{doc,score}]:[];
      });
    }):await searchMemory(docs,scene,query=>{
      if(query!==scene.primary)verifySources();
      return retrieval.scores(docs,query,scope,lexicalStore,guard);
    });
    guard();
    const sameScope=state.echoScope===scope;
    const previousEcho=sameScope?state.echo:{};
    const echoEvidence=sameScope?state.echoEvidence||{}:{};
    const echo=corpus?retainEcho(Object.keys(previousEcho||{}).map(id=>corpus.resolve(id)).filter(Boolean),previousEcho,echoEvidence):previousEcho;
    const location=locateHistory(rows,scene.user);
    const candidates=corpus?corpus.candidates(recall.scores,scene,echo,recall.anchor,location.ids):docs;
    const scores=corpus?candidates.map(doc=>recall.scores.get(doc.id)||0):recall.scores;
    const query=['expanded','deep'].includes(recall.stage)?scene.expanded:scene.primary;
    const budgetPlan=planHybridBudget(budget,query,options.adaptive,{...recall,historyLocation:location,mode:cfg.weaveMode,cue:scene.cue});
    const limit=budgetPlan.budget;
    const requestedActor=cfg.weaveMode==='archive'?'':activeViewpoint(scope,type);
    const actor=unambiguousViewpoint(l,requestedActor);
    const enabled=cfg.weaveMode!=='archive';
    const perspective=recallViewpoint(l,actor,query,Math.min(360,Math.floor(limit*.25)));
    const publicKnowledge=recallPublicKnowledge(l,query,enabled?Math.min(480,Math.floor(limit*.15)):0);
    const roleCost=perspective.content?cost('\n\n'+perspective.content):0;
    const publicCost=publicKnowledge.content?cost('\n\n'+publicKnowledge.content):0;
    const result=hybrid(rows,entities,query,{
      ...options, budget:Math.max(0,limit-roleCost-publicCost), adaptive:false,
      docs:candidates, scores, sceneHints:scene.hints, recallAnchor:recall.anchor, historyReferences:location.ids, historyLocation:location, primaryQuery:scene.primary, castQuery:scene.castQuery, lexicalStore,
      echo,echoEvidence,advance:!sameScope||state.echoTurn!==recallTurnKey(chat,visible),
      vectorRank:cfg.vectorEnabled&&vectorHealth.ready({...cfg,vectorKey:credentials.get(cfg.vectorUrl).key})?(ranked,query)=>vector.rank(ranked,query,{...cfg,vectorKey:credentials.get(cfg.vectorUrl).key},scope):null,
    });
    const knowledgeEvidence=[...publicKnowledge.evidence,...perspective.evidence];
    const content=[result.content,publicKnowledge.content,perspective.content].filter(Boolean).join('\n\n');
    return {
      ...result, estimate:cost(content), budget:limit, budgetReason:budgetPlan.reason, budgetCeiling:budgetPlan.ceiling, recallStage:recall.stage, recallConfidence:recall.confidence, historyLocation:location, knowledgeEvidence,
      content,
      selected:[...new Set([...result.selected,...publicKnowledge.selected,...perspective.selected])],
      viewpoint:perspective.content?actor:'',
      viewpointCount:perspective.evidence.length,
      publicKnowledgeCount:publicKnowledge.evidence.length,
    };
  }
  function archivePatch(patch){
    const d=vars().shiyi_v01||{};
    saveVars({...d,archiveUI:{...d.archiveUI,...patch}});
    archiveRevision++;
  }
  function snapshot(key,r,kind){const a=archive();const history={...a.history};history[key]=[{...r,savedAt:new Date().toISOString(),kind},...(history[key]||[])].slice(0,20);return {archiveUI:{...a,history}};}
  function currentSource(floor,key){
    messageCatalog.touch(floor);
    const message=messageCatalog.snapshot({reconcile:true}).get(floor);
    if(!message||sourceKey(message)!==key)throw Error('原楼层已删除或改写，无法应用旧版本');
  }
  function jump(floor){const el=hostDocument.querySelector(`#chat .mes[mesid="${Number(floor)}"]`);if(!el){notice('原楼层未加载，请先加载历史聊天');return false;}el.scrollIntoView({block:'center',behavior:'smooth'});return true;}

  const config=(d=vars().shiyi_v01||{})=>{const saved=d.settings||{};return {...settingsDefault,...saved,summaryMode:saved.summaryMode||'auto'};};
  const records=()=>vars().shiyi_v01?.records||{};
  const activeRecords=(messages=getMessageSource())=>readMemory(messages).summaries();
  const context=()=>hostWindow.SillyTavern?.getContext?.()||window.SillyTavern?.getContext?.()||{};
  const chatIdentity=()=>{
    if(shared.chatIdentity)return shared.chatIdentity();
    const c=context();
    const chatId=String(c.chatId??c.chatMetadata?.chat_id??'');
    const char=String(c.characterId??c.character_id??c.name2??'');
    const legacyScope=chatId?`${char}::${chatId}`:'';
    const owner=c.groupId!=null?`group:${c.groupId}`:`character:${c.characters?.[c.characterId]?.avatar||char}`;
    return {scope:shared.scope?.()??(chatId?JSON.stringify([owner,chatId]):''),owner,chatId,legacyScope};
  };
  const identity=()=>chatIdentity().scope;
  const chatLabel=()=>{
    const c=context(); const name=String(c.name2||c.characters?.[c.characterId]?.name||'角色').slice(0,24);
    const chat=String(c.chatId||'聊天').replace(/\.jsonl$/i,'').slice(0,28);
    const suffix=hash(identity()).slice(0,6);
    return `拾忆｜${name}｜${chat}｜${suffix}`;
  };
  function hash(str){let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16).toUpperCase().padStart(8,'0');}
  const sourceKey=m=>`${m.message_id}:${hash(String(m.message??''))}`;
  const notice=(msg,toastKind='auto')=>{
    console.info('[拾忆]',msg);
    const el=$('#shiyi-status',state.root);
    if(el)el.textContent=msg;
    if(toastKind===false||hostDocument.hidden||!msg)return;
    const text=String(msg);
    const kind=toastKind!=='auto'?toastKind:/失败|异常/.test(text)?'error':/未加载|为空|未发现|不存在|禁止|冲突|取消|没有选中|没有可核对|已切换|请先/.test(text)?'warn':/已更新|已保存|成功|已隐藏|已恢复|已归档|修改成功/.test(text)?'success':'info';
    uiToast(text,{doc:hostDocument,kind});
  };
  const error=(e)=>{console.error('[拾忆]',e);notice('操作失败：'+(e?.message||e));};
  const messageCatalog=createMessageCatalog({context,scope:identity,last:()=>api('getLastMessageId'),
    read:(start,end,full)=>api('getChatMessages',full||start!==end?`${start}-${end}`:String(start),{role:'assistant',hide_state:'all'}),
  });
  function getMessageSource({reconcile=false,swipe=false}={}){
    const source=messageCatalog.snapshot({reconcile});
    const excludeFloor=swipe?source.last:undefined;
    if(source.trusted)return {source,excludeFloor};
    const messages=source.messages();
    return swipe?messages.filter(message=>message.message_id!==excludeFloor):messages;
  }
  function getMessages(){return messageCatalog.snapshot().messages();}
  function extract(str,cfg=config()){return extractSummary(str,cfg);}
  // 剧情日期解析：支持年月日、月日、中文上午/中午/下午、起止范围和跨日。
  // 缺少年份时仅使用用户在设置中确认的剧情年份，不以现实年份填充。
  function storyYear(){const y=Number(config().storyYear||0);return y>=1000&&y<=9999?y:null;}
  function parseStoryTime(content,baseYear=storyYear()){return storyTimeLabel(content,baseYear);}
  function modal(title, body, buttons, registerFinish) {
    return new Promise(resolve => {
      const overlay = hostDocument.createElement('div');
      overlay.className = 'shiyi-overlay';
      const dialog = hostDocument.createElement('div');
      dialog.className = 'shiyi-dialog';
      if (body.classList.contains('shiyi-editor')) dialog.classList.add('shiyi-dialog-wide');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-label', title);
      const heading = hostDocument.createElement('h3');
      heading.textContent = title;
      const content = hostDocument.createElement('div');
      content.className = 'shiyi-body';
      content.append(body);
      const actions = hostDocument.createElement('div');
      actions.className = 'shiyi-actions';
      dialog.append(heading, content, actions);
      overlay.append(dialog);
      const dismissButton = buttons.find(b => b.value === 'cancel' || b.value === 'close' || b.value === false);
      const onKey = event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (hostDocument.querySelector('.cap-ui-portal')) return;
        if (dismissButton) {
          event.preventDefault();
          finish(dismissButton.value);
        }
      };
      let adapter, finished = false;
      const finish = value => {
        if (finished) return;
        finished = true;
        hostDocument.removeEventListener('keydown', onKey);
        if (adapter) adapter.destroy();
        overlay.remove();
        state.open = false;
        state.closeModal = null;
        resolve(value);
      };
      state.closeModal = () => finish(dismissButton ? dismissButton.value : 'cancel');
      if (registerFinish) registerFinish(finish);
      if (dismissButton) {
        overlay.addEventListener('pointerdown', event => {
          if (event.target === overlay) finish(dismissButton.value);
        });
      }
      buttons.forEach(({label, value, kind}) => {
        const button = hostDocument.createElement('button');
        button.type = 'button';
        button.textContent = label;
        if (kind) button.className = kind;
        button.onclick = () => finish(value);
        actions.append(button);
      });
      hostDocument.addEventListener('keydown', onKey);
      hostDocument.body.append(overlay);
      state.open = true;
      try { adapter = mountSelects(overlay); }
      catch (cause) { console.warn('[拾忆] 保留原生选择器', cause); }
    });
  }
  const characterKey=()=>chatIdentity().owner.replace(/^character:/,'');
  // Keep the stable card identity for ownership; use its visible card name only for the worldbook title.
  const oldBookName=()=>`拾忆｜角色｜${hash(characterKey())}`;
  const bookName=()=>{
    const c=context(), characterId=c.characterId??c.character_id;
    if(chatIdentity().owner.startsWith('group:'))return oldBookName();
    const name=String(shared.roleIdentity?.()?.name||c.characters?.[characterId]?.name||c.name2||'').trim();
    return name ? name+'记忆' : oldBookName();
  };
  const check=id=>{if(state.disposed||identity()!==id)throw Error('聊天已切换，请重试');};
  const ordered=rows=>Object.entries(rows).sort((a,b)=>a[1].sourceMessage-b[1].sourceMessage);
  const numbered=rows=>Object.fromEntries(ordered(rows).map(([k,r],i)=>[k,{...r,title:!r.title||/^剧情摘要\s*\d+$/.test(r.title)?`剧情摘要 ${i+1}`:r.title}]));
  const formatRows=rows=>Object.values(numbered(rows)).map(r=>`【${r.storyTime||'日期未识别'}｜${r.title}】\n${r.content}`).join('\n\n');
  let writes=Promise.resolve();
  function serial(fn){const task=writes.then(fn,fn);writes=task.catch(()=>{});return task;}
  async function readArchive(id,discovered){
    check(id);
    const data=vars().shiyi_v01||{}, base=bookName(), owner=characterKey();
    const {chatId,legacyScope}=chatIdentity();
    const owns=e=>e.extra?.shiyi_owner===owner&&typeof e.extra?.shiyi_chat==='string';
    const matches=e=>owns(e)&&(e.extra.shiyi_chat===id||e.extra.shiyi_chat===legacyScope||
      (!e.extra.shiyi_chat.startsWith('[')&&e.extra.shiyi_chat.split('::').slice(1).join('::')===chatId));
    const listedNames=api('getWorldbookNames');
    if(!Array.isArray(listedNames))throw Error('无法读取世界书列表');
    const names=[...new Set([...listedNames,...(discovered?[discovered]:[])])];
    const suffix=hash(owner);
    const separate=base.endsWith('记忆')
      ? base.slice(0,-2)+'（'+suffix+'）记忆'
      : base+'｜'+suffix;
    // Prefer the existing card-specific book even if the first card was removed.
    // Never adopt a book solely because its title matches.
    let name=base, entries=[];
    const inherited=[];
    for(const candidate of [separate,base]){
      if(!names.includes(candidate))continue;
      let found;
      try { found=await readWorldbook(api,check,candidate,id); }
      catch(error){
        if(!missingWorldbook(error))throw error;
        names.splice(names.indexOf(candidate),1);
        continue;
      }
      if(found.length&&found.every(owns)){
        name=candidate;
        entries=found;
        break;
      }
      inherited.push(...found.filter(matches));
      if(candidate===base){
        if(names.includes(separate))throw Error('拾忆专属世界书名称也已被占用：'+separate);
        name=separate;
      }
    }
    const rows={...data.records};
    let imported=false;
    function importRow(key,row){
      if(typeof key!=='string'||!key||['__proto__','constructor','prototype'].includes(key)||!row||typeof row.content!=='string'||hasOwn(rows,key)||data.deletedKeys?.[key]||suppressUndoneProjection(data,key))return;
      rows[key]=row;
      imported=true;
    }
    for(const entry of [...inherited,...entries.filter(matches)]){
      for(const [key,row] of Object.entries(entry.extra.shiyi_rows||{}))importRow(key,row);
    }
    // Migrate all recognized historic projection names, even after archiveVersion=2.
    // Preserve old books for rollback, and only copy records owned by this card and chat.
    const previous=data.book||api('getChatWorldbookName','current');
    const legacyNames=new Set([oldBookName(),previous].filter(
      book=>typeof book==='string'&&book!==name&&book.startsWith('拾忆｜')&&names.includes(book)));
    for(const oldName of legacyNames){
      let old=[];
      try { old=await readWorldbook(api,check,oldName,id); }
      catch(error){ if(!missingWorldbook(error))throw error; }
      for(const entry of old){
        if(matches(entry)){
          for(const [key,row] of Object.entries(entry.extra?.shiyi_rows||{}))importRow(key,row);
        }
        if(data.archiveVersion!==2){
          const key=entry.extra?.shiyi_key;
          if(typeof key!=='string'||(entry.extra?.shiyi_owner&&entry.extra.shiyi_owner!==owner))continue;
          importRow(key,{title:entry.name,content:entry.content,sourceMessage:entry.extra.shiyi_message_id,
            sourceHash:key.split(':').slice(1).join(':'),storyTime:parseStoryTime(entry.content)});
        }
      }
    }
    return {name,owner,names,entries,owns,matches,rows,imported};
  }
  async function recoverArchive(id){
    const book=await readArchive(id);
    check(id);
    if(book.imported){
      const latest=vars().shiyi_v01||{};
      saveVars({...latest,records:{...book.rows,...latest.records},archiveVersion:2});
      changed();
    }
    archiveCheckedScope=id;
    return book;
  }
  async function projectLegacyWorldbook(id,active,{name,owner,names,entries,owns,matches},retried=false){
    const content=formatRows(active);
    const intact=e=>String(e.content??'')===formatRows(e.extra.shiyi_rows||{});
    // Keep manually edited worldbook text and keep it out of automatic injection until reviewed.
    const conflict=entries.some(e=>matches(e)&&!intact(e));
    if(conflict)notice('拾忆世界书存在手动修改，已保留原内容；请在世界书中核对。');
    if(entries.length&&!entries.some(owns))throw Error('同名世界书已存在且不属于拾忆，请先处理名称冲突：'+name);
    const existing=entries.find(e=>owns(e)&&e.extra.shiyi_chat===id&&intact(e));
    const enable=!!content;
    let projection=existing;
    if(content&&!projection){
      if(!names.includes(name)){
        // getWorldbookNames may be stale, so probe existence before creating.
        let exists=false;
        try { await readWorldbook(api,check,name,id); exists=true; }
        catch(error){ if(!missingWorldbook(error))throw error; }
        if(exists){
          if(retried)throw Error('世界书列表正在更新，请稍后重试');
          const refreshed=await readArchive(id,name);
          check(id);
          return projectLegacyWorldbook(id,active,refreshed,true);
        }
        if(!exists){
          if(!await api('createWorldbook',name,[]))throw Error('世界书创建未成功，请检查酒馆世界书列表');
          check(id);
          // A few hosts update their worldbook index asynchronously after creation.
          let ready=false;
          for(let attempt=0;attempt<3;attempt++){
            try { await readWorldbook(api,check,name,id); ready=true; break; }
            catch(error){ if(!missingWorldbook(error))throw error; }
            if(attempt<2)await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));
            check(id);
          }
          if(!ready)throw Error('世界书已请求创建，但宿主尚未能读取，请稍后重试；不会重复创建条目');
        }
      }
      check(id);
      if(entries.length&&!entries.some(owns))throw Error('拾忆世界书名称冲突，请检查');
      const result=await api('createWorldbookEntries',name,[{name:chatLabel(),content,enabled:false,strategy:{type:'constant',keys:[]},probability:100,extra:{shiyi_owner:owner,shiyi_chat:id,shiyi_rows:active}}]);
      check(id);
      projection=result?.new_entries?.[0];
      if(!projection)throw Error('创建聊天条目失败');
    }
    if(projection&&enable&&entries.some(e=>!isManagedEntry(e))&&
      !api('getGlobalWorldbookNames').includes(name)&&api('getChatWorldbookName','current')!==name){
      throw Error('拾忆世界书含其他条目，请手动核对其挂载');
    }
    const modify=e=>{
      if(!isManagedEntry(e))return e;
      if(e.uid!==projection?.uid)return e.enabled?{...e,enabled:false}:e;
      if(!intact(e))throw Error('拾忆世界书内容已变化，请重新准备');
      if(e.enabled===enable&&e.content===content&&JSON.stringify(e.extra.shiyi_rows)===JSON.stringify(active))return e;
      return {...e,enabled:enable,content,extra:{...e.extra,shiyi_rows:active}};
    };
    const candidates=existing||!projection?entries:[...entries,projection];
    if(candidates.some(e=>modify(e)!==e)){
      await writeWorldbook(api,check,name,id,modify);
      const updated=await readWorldbook(api,check,name,id);
      if((projection&&!updated.some(e=>e.uid===projection.uid))||updated.some(e=>modify(e)!==e))throw Error('拾忆世界书更新未完成');
    }
    await syncWorldbookMounts(api,check,id,enable?name:null);
  }
  function memoryRoute(id,view,cfg,limit){
    const settings=cfg.summaryMode;
    return routeMemoryFromStats(settings,settings==='auto'?view.summaryStats():undefined,
      limit??cfg.weaveBudget,state.routeScope===id?state.routeMode:undefined,
      cfg.engine==='hybrid'&&cfg.vectorEnabled&&!!cfg.vectorUrl&&!!cfg.vectorModel);
  }
  async function prepareMemoryRoute(id,messages,limit,force=false,settings){
    let book=archiveCheckedScope!==id||force?await recoverArchive(id):undefined;
    check(id);
    let view=readMemory(messages);
    const cfg=settings||config();
    let route=memoryRoute(id,view,cfg,limit);
    if(route.mode==='legacy'&&!book){
      book=await recoverArchive(id);
      if(book.imported){
        view=view.withData(vars().shiyi_v01);
        route=memoryRoute(id,view,cfg,limit);
      }
    }
    if(route.mode==='legacy')await projectLegacyWorldbook(id,view.summaries(),book);
    else await syncWorldbookMounts(api,check,id,null);
    check(id);
    state.routeScope=id;state.routeMode=route.mode;state.routeProfile=route.profile;state.routeReason=route.reason;
    return {memoryView:view,cfg:{...cfg,summaryMode:route.mode,vectorEnabled:route.profile==='enhanced'}};
  }
  async function writeRows(id,rows,patch={}){
    check(id);
    const data=vars().shiyi_v01||{};
    await saveVars({...data,...patch,records:rows});
    check(id);
    changed();
  }
  async function addMemory(candidate,title,content,restore=false){return serial(async()=>{
    const id=candidate.chat;check(id);if(blocked(candidate.key)&&!restore)throw Error('该版本摘要已删除');const source=readFloor(candidate.id);
    if(!source||hash(String(source.message??''))!==candidate.key.split(':').slice(1).join(':'))throw Error('原始正文已改变，请重新审核');
    const rows={...records()};
    if(rows[candidate.key]&&!blocked(candidate.key))return notice('这条摘要已经归档');
    rows[candidate.key]={...rows[candidate.key],title,content,sourceMessage:candidate.id,
      sourceHash:candidate.key.split(':').slice(1).join(':'),storyTime:parseStoryTime(content),
      createdAt:rows[candidate.key]?.createdAt||new Date().toISOString()};
    if(restore){
      const deletedKeys={...vars().shiyi_v01?.deletedKeys};
      delete deletedKeys[candidate.key];
      await writeRows(id,rows,{deletedKeys});
      state.deferred.delete(candidate.id);
    }else await writeRows(id,rows);
    const persisted=records()[candidate.key];
    if(!persisted||persisted.title!==title||persisted.content!==content||blocked(candidate.key))throw Error('摘要写入未确认，请重试');
    state.seen.add(candidate.key);
    notice('已更新当前聊天记忆');
  });}
  function review(candidate){
    const current=c=>!state.disposed&&identity()===c.chat;
    const defer=c=>{state.deferred.set(c.id,c);persistReview(c);};
    return recoverReview(candidate,{current,defer,report:error,run:async candidate=>{
      if(!current(candidate))return;
      if(blocked(candidate.key)){removeReview(candidate);return;}
      if(records()[candidate.key])return;
      if(shared.flags.memory===false){defer(candidate);return;}
      currentSource(candidate.id,candidate.key);
      const n=Object.values(records()).filter(r=>r.sourceMessage<candidate.id).length+1;
      const wrap=hostDocument.createElement('div');
      wrap.innerHTML=`<p class="shiyi-muted">来源：第 ${candidate.id} 楼 · 注入前请核对正史</p><label>记忆标题<input id="shiyi-title" maxlength="40" value="剧情摘要 ${n}"></label><label>记忆内容<textarea id="shiyi-content" rows="10"></textarea></label>`;
      const titleInput=$('#shiyi-title',wrap),contentInput=$('#shiyi-content',wrap);
      titleInput.value=candidate.draftTitle??(summaryTitle(candidate.content)||`剧情摘要 ${n}`);
      contentInput.value=candidate.draftContent??candidate.content;
      let timer, warned=false;
      const flush=()=>{
        clearTimeout(timer);
        candidate.draftTitle=titleInput.value;
        candidate.draftContent=contentInput.value;
        if(!persistReview(candidate)&&!warned){
          warned=true;
          notice('审核草稿暂无法保存到本地，刷新前请完成审核或复制草稿','warn');
        }
      };
      const input=()=>{clearTimeout(timer);timer=setTimeout(flush,250);};
      titleInput.addEventListener('input',input);contentInput.addEventListener('input',input);
      titleInput.addEventListener('change',flush);contentInput.addEventListener('change',flush);
      flushReviewDraft=flush;
      flush();
      let choice;
      try{choice=await modal('拾忆 · 待审核记忆',wrap,[{label:'拒绝',value:'reject'},{label:'稍后处理',value:'later'},{label:'确认注入',value:'confirm',kind:'primary'}]);}
      finally{
        flush();if(flushReviewDraft===flush)flushReviewDraft=undefined;
        titleInput.removeEventListener('input',input);contentInput.removeEventListener('input',input);
        titleInput.removeEventListener('change',flush);contentInput.removeEventListener('change',flush);
      }
      if(!current(candidate))return;
      if(shared.flags.memory===false){defer(candidate);return;}
      if(choice==='confirm'){
        const title=candidate.draftTitle.trim()||`剧情摘要 ${n}`;
        const content=candidate.draftContent.trim();
        if(!content){defer(candidate);notice('摘要为空，已保留待审核');return;}
        await addMemory(candidate,title,content);
        const saved=records()[candidate.key];
        if(current(candidate)&&saved?.title===title&&saved?.content===content)removeReview(candidate);
      }else if(choice==='reject'){
        await markDeleted(candidate.chat,[candidate.key]);
        removeReview(candidate);
        if(current(candidate)){state.seen.add(candidate.key);notice('已拒绝，本次运行不再提示该摘要');}
      }else{
        defer(candidate);state.seen.add(candidate.key);
        notice('已暂缓：本楼层不会自动重复弹窗，可点击「待审核」手动处理');
      }
    }});
  }
  async function verifyGlobal(force=true){
    const id=identity();
    if(!id||generation)return;
    return serial(async()=>{
      if(generation)return;
      check(id);
      const messages=getMessageSource({reconcile:true});
      const revision=JSON.stringify([id,archiveRevision,state.messageVersion?.()]);
      let memoryView;
      if(force||projectedRevision!==revision){
        ({memoryView}=await prepareMemoryRoute(id,messages,undefined,force));
      }
      if(generation)return;
      check(id);
      if(memoryView){
        const current=getMessageSource();
        if(!sameSources(messages,current))return;
        projectedRevision=JSON.stringify([id,archiveRevision,state.messageVersion?.()]);
      }
      ledger(memoryView?.withData(vars().shiyi_v01) || readMemory(messages));
      await reconcileAutoHide(id,state.routeMode==='unified');
      return messages;
    });
  }
  const generationMessages=type=>getMessageSource({swipe:type==='swipe'});
  async function prepareGeneration(chat,type,contextSize){
    const id=identity();
    invalidateGeneration();
    if(!id||state.disposed)return;
    const ticket={};
    generation=ticket;
    clearTimeout(inputWarmTimer);
    state.recallTiming='准备中';
    migration.pause();
    const checkTicket=()=>{check(id);if(generation!==ticket)throw Error('生成期间剧情已更新，请重新发送');};
    try{
      return await serial(async()=>{
        checkTicket();
        const messages=generationMessages(type);
        const rawCfg=config();
        const routeLimit=Number.isFinite(contextSize)?Math.min(rawCfg.weaveBudget,Math.max(0,contextSize)):rawCfg.weaveBudget;
        const {memoryView,cfg}=await prepareMemoryRoute(id,messages,routeLimit);
        if(cfg.summaryMode==='legacy')await reconcileAutoHide(id,false);
        const revision=archiveRevision;
        const guardSources=()=>{
          checkTicket();
          if(archiveRevision!==revision||!sameSources(messages,generationMessages(type)))throw Error('生成期间剧情已更新，请重新发送');
        };
        checkTicket();
        const input=Array.isArray(chat)?chat:(context().chat||[]);
        const configured=Number(cfg.weaveBudget);
        const configuredLimit=Number.isFinite(configured)?Math.max(0,Math.floor(configured)):0;
        const budget=Number.isFinite(contextSize)
          ? Math.min(configuredLimit,Math.max(0,Math.floor(contextSize))) : configuredLimit;
        let result;
        try{
          const view=memoryView.withData(vars().shiyi_v01);
          const began=Date.now();
          try {
            result=await boundedRecall(guard=>recallForGeneration(input,view,view.summaries(),cfg,id,guard,budget,()=>{guard();guardSources();},type),{
              guard:checkTicket,cancel:()=>{if(generation===ticket)retrieval.stop();},
            });
            state.recallTiming=`${Date.now()-began} ms`;
          } catch(cause) {
            if(!(cause instanceof RecallTimeout))throw cause;
            guardSources();
            state.recallTiming=`${Date.now()-began} ms · 超时，本轮跳过动态记忆`;
            state.weaveResult=null;
            return;
          }
          guardSources();
          if(result.viewpoint&&activeViewpoint(id,type)!==result.viewpoint)throw Error('发言角色已变化，请重新发送');
          const estimate=cost(result.content);
          if(estimate>budget)throw Error('动态记忆超过本轮估算预算');
          result={...result,estimate,budget:result.budget??budget};
          if(result.content){
            if(typeof context().setExtensionPrompt!=='function')throw Error('当前酒馆不支持档案记忆注入');
            context().setExtensionPrompt(promptKey,result.content,1,4,false,0);
          }
        }catch(e){
          guardSources();
          state.weaveResult=null;
          error(e);
          return;
        }
        state.echoScope=id;
        state.echo=result.echo||{};
        state.echoEvidence=result.echoEvidence||{};
        state.echoTurn=recallTurnKey(input,sceneQuery(input,[]).query);
        state.weaveResultScope=id;
        state.weaveResult=result;
        return result;
      });
    }catch(e){
      if(generation===ticket)invalidateGeneration();
      throw e;
    }
  }
  const advised=new Set();
  function suggestMode(id){
    const cfg=config();if(!cfg.modeAdvice||cfg.summaryMode!=='legacy'||advised.has(id))return;
    const rows=Object.values(records());let bytes=0;for(const r of rows)bytes+=String(r.content||'').length;
    if(rows.length<200&&bytes<24000)return;
    advised.add(id);notice('历史摘要已积累 '+rows.length+' 条，建议在拾忆设置中开启超长模式（不会自动切换）。');
  }
  let inputWarmTimer, inputWarmSnapshot;
  function onDraftInput(event){
    if(shared.flags.memory===false||event.target?.id!=='send_textarea'||event.isComposing)return;
    clearTimeout(inputWarmTimer);
    const snapshot=inputWarmSnapshot;
    if(!snapshot||generation||state.disposed)return;
    inputWarmTimer=setTimeout(()=>{
      if(shared.flags.memory===false||snapshot!==inputWarmSnapshot||generation||state.disposed||identity()!==snapshot.id||state.messageVersion?.()!==snapshot.version||archiveRevision!==snapshot.revision)return;
      warmLocal(snapshot.id,snapshot.messages,config());
    },350);
  }
  hostDocument.addEventListener?.('input',onDraftInput);
  let warmKey='', warmCorpusRevision=null, warmStatus='等待空闲', warming=false, warmRetryAt=0, warmEpoch=0;
  function warmLocal(id,messages,cfg){
    if(shared.flags.memory===false||warming||Date.now()<warmRetryAt||generation||hostDocument.hidden||state.open||state.queue.length||cfg.engine!=='hybrid'||state.routeMode!=='unified'||typeof Worker==='undefined')return;
    const revision=archiveRevision, sourceVersion=state.messageVersion?.(), epoch=warmEpoch;
    const key=JSON.stringify([id,revision,sourceVersion,persistedTableRevision,cfg.weaveMode,cfg.weaveKinds,cfg.layers]);
    if(key===warmKey)return;
    warming=true;
    const run=async task=>{try{
      const guard=()=>{
        task?.check();
        if(state.disposed||generation||state.open||epoch!==warmEpoch||identity()!==id||archiveRevision!==revision||hostDocument.hidden||sourceVersion!==state.messageVersion?.())throw Error('预热已过期');
      };
      guard();
      const view=readMemory(messages), rows=view.summaries();
      const candidateToken=warmCorpusRevision?indexRevision(view,cfg):null;
      guard();
      if(candidateToken&&candidateToken===warmCorpusRevision){warmKey=key;warmStatus='记忆内容无变化，复用已建索引';return;}
      // Small corpora use exact on-demand lexical bags; their persisted shards are never queried.
      if(Object.keys(rows).length+view.activeDossiers(rows).length<shardThreshold&&view.summaryStats().estimate<1024*1024){
        warmKey=key;warmCorpusRevision=null;warmStatus='小语料按需缓存，不写分片';return;
      }
      const {corpus}=recallInputs([],view,rows,{...cfg,summaryMode:'unified'},cfg.weaveBudget);
      const token=corpus?indexRevision(view,cfg):null;
      if(corpus&&!token){warmKey=key;warmStatus='宿主消息版本不可用：按需分片检索';return;}
      const result=corpus?await retrieval.warmBlocks(corpus.documents(),id,guard,token,task):null;
      guard();if(result){warmKey=key;warmCorpusRevision=token;}else warmRetryAt=Date.now()+30000;warmStatus=result?'本地索引已预热':'后台线程不可用：按需检索';
    }catch{warmRetryAt=Date.now()+3000;warmStatus='预热让位或已过期';}finally{warming=false;}};
    if(shared.maintenance){
      warming=false;
      shared.maintenance.enqueue('拾忆索引',async task=>{if(warming)return;warming=true;await run(task);},maintenancePriority.index,{lane:'index',scoped:true});
    }else if(typeof hostWindow.requestIdleCallback==='function')hostWindow.requestIdleCallback(()=>void run());
    else setTimeout(()=>void run(),50);
  }
  const scanRetry=createScanRetry();
  const checkpointDue=createCheckpointThrottle();
  let checkpointStatus={scope:null,message:'尚未备份'};
  async function autoCheckpoint(id,task){
    if(!shared.checkpoints||!shared.autoCheckpointEnabled?.(id)||hostDocument.hidden||generation||state.disposed||!checkpointDue(id))return;
    try{
      task?.check();check(id);
      const data=vars().shiyi_v01||{};
      if(!Object.keys(data.records||{}).length&&!Object.keys(data.deletedKeys||{}).length&&!data.archiveUI?.dossier?.length)return;
      const report=await shared.checkpoints.save(id,memoryBackupSnapshot(id,data));
      checkpointStatus={scope:id,message:report.created?'已自动备份':'记忆未变化'};
    }catch(e){checkpointStatus={scope:id,message:'自动备份失败：'+e.message};}
  }
  async function scan(task){
    if(shared.flags.memory===false||state.busy||state.disposed||generation)return;
    const id=identity();if(!id||!scanRetry.ready(id))return;
    if(id!==state.current){retrieval.stop();vector.reset();migration.reset();migrationScope="";state.closeModal?.();state.current=id;state.seen.clear();state.deferred.clear();state.stability.clear();state.queue=[];state.reviewRevision=undefined;draftRestoreVersion=undefined;draftStatus='等待核对';archiveRevision++;}
    let messages;
    state.busy=true;try{messages=await verifyGlobal(false);}finally{state.busy=false;}
    if(!messages||id!==identity()||generation)return;
    task?.check();
    if(shared?.flags?.memory===false||state.open)return;
    state.busy=true;
    try{
      const data=vars().shiyi_v01||{}, cfg=config(data), existing=data.records||{}, deleted=data.deletedKeys||{};
      suggestMode(id);
      const source=messages.source;
      const fallback=source?null:new Map(messages.map(message=>[message.message_id,message]));
      const at=floor=>source?source.get(floor):fallback.get(floor);
      const liveKey=floor=>{const message=at(floor);return message&&sourceKey(message);};
      state.queue=state.queue.filter(q=>q.chat===id&&liveKey(q.id)===q.key&&!deleted[q.key]);
      for(const [floor,q] of state.deferred)if(q.chat!==id||liveKey(floor)!==q.key||deleted[q.key]||existing[q.key])state.deferred.delete(floor);
      const restoreVersion=source?JSON.stringify([id,source.revision,archiveRevision,cfg.start,cfg.end]):null;
      if(restoreVersion===null||draftRestoreVersion!==restoreVersion){
        const stored=drafts.read(id);
        if(stored.ok){
          const {recovered,resolved,inactive}=recoverReviewCheckpoints(id,stored.rows,{
            sourceAt:at,sourceKey,extract:body=>extract(body,cfg),records:existing,deleted,
          });
          for(const key of resolved)drafts.remove(id,key);
          for(const candidate of recovered){
            if(!state.deferred.has(candidate.id))state.deferred.set(candidate.id,candidate);
            state.seen.add(candidate.key);
          }
          const restoredKeys=new Set(recovered.map(c=>c.key));
          state.queue=state.queue.filter(q=>!restoredKeys.has(q.key));
          draftRestoreVersion=restoreVersion;
          draftStatus=`待审核检查点 ${recovered.length} 条 / 旧来源或已归档保留 ${inactive.length} 条`;
        }else draftStatus='本地检查点读取失败，保留原存储';
      }
      const queuedFloors=new Set(state.queue.map(q=>q.id));
      const now=Date.now();
      const tags=JSON.stringify([cfg.start,cfg.end]);
      if(tags!==state.reviewTags)state.stability.clear();
      const changedFloors=source&&tags===state.reviewTags?source.changesSince(state.reviewRevision):null;
      const inspect=changedFloors?[...changedFloors].map(at).filter(Boolean):source?source.values():messages;
      for(const m of inspect){
        const idNum=m.message_id;
        const key=sourceKey(m);
        if(deleted[key]||state.deferred.has(idNum)||existing[key]||state.seen.has(key)||queuedFloors.has(idNum))continue;
        const content=extract(String(m.message??''),cfg);if(!content)continue;
        const prev=state.stability.get(idNum);
        if(!prev||prev.key!==key||tags!==state.reviewTags)state.stability.set(idNum,{key,since:now,content});
      }
      // 流式输出可能提前闭合标签，正文连续稳定八秒后再审核。
      for(const [floor,pending] of state.stability){
        const {key,since,content}=pending;
        if(liveKey(floor)!==key||deleted[key]||existing[key]||state.seen.has(key))state.stability.delete(floor);
        else if(now-since>=8000&&!queuedFloors.has(floor)&&!state.deferred.has(floor)){
          state.stability.delete(floor);
          state.seen.add(key);
          state.queue.push({key,id:floor,content,chat:id});
        }
      }
      state.reviewRevision=source?.revision;
      state.reviewTags=tags;
    }finally{state.busy=false;}
    void autoCheckpoint(id,task);
    if(id!==identity()||generation||state.disposed||task?.signal.aborted)return;
    const mc=config();
    inputWarmSnapshot={id,messages,version:state.messageVersion?.(),revision:archiveRevision};
    warmLocal(id,messages,mc);
    if(vectorHealth.ready({...mc,vectorKey:credentials.get(mc.vectorUrl).key})&&mc.vectorEnabled&&mc.vectorMigration&&mc.vectorUrl&&mc.vectorModel&&state.routeProfile==='enhanced'&&mc.engine==='hybrid'&&!hostDocument.hidden&&!generation){
      const key=vectorScope(id,mc), stamp=JSON.stringify([archiveRevision,state.messageVersion?.()]);
      if(migrationScope!==key||migrationRevision!==stamp){
        migrationRevision=stamp;
        const rows=activeRecords(messages), meta=archive().meta||{};
        const nextTexts=[...new Set(Object.entries(rows).sort((a,b)=>Number(!!meta[b[0]]?.star)-Number(!!meta[a[0]]?.star)||b[1].sourceMessage-a[1].sourceMessage).map(([,r])=>r.title+' '+r.content))];
        if(migrationScope!==key||nextTexts.length!==migrationTexts.length||nextTexts.some(t=>!migrationTextSet.has(t))){migrationScope=key;migrationTexts=migration.revise(key,nextTexts);migrationTextSet=new Set(nextTexts);}
      }
      const texts=migrationTexts;
      const migrate=async vectorTask=>{
        const release=vectorTask?.reserve(768*1024);
        if(vectorTask&&!release)return;
        const cancel=()=>migration.pause();
        vectorTask?.signal.addEventListener('abort',cancel,{once:true});
        try {
          await migration.step(key,texts,{...mc,vectorKey:credentials.get(mc.vectorUrl).key},()=>{
            if(vectorTask?.signal.aborted||generation||state.disposed||identity()!==id||hostDocument.hidden||state.routeProfile!=='enhanced'||
              migrationRevision!==stamp||stamp!==JSON.stringify([archiveRevision,state.messageVersion?.()]))return false;
            const current=config();
            return current.vectorEnabled&&current.vectorMigration&&vectorScope(id,current)===key;
          });
        } finally {
          vectorTask?.signal.removeEventListener('abort',cancel);
          release?.();
        }
      };
      if(shared.maintenance)shared.maintenance.enqueue('拾忆向量',migrate,maintenancePriority.vector,{lane:'vector',scoped:true});
      else void migrate().catch(error);
    }
    if(shared?.flags?.memory!==false&&state.queue.length&&!state.open){const item=state.queue.shift();void review(item).catch(error);}
  }
  // 手动批量导入：只扫描当前存档的已闭合摘要；按消息楼层顺序写入。
  async function importHistory(){
    if(state.open)return;
    const chat=identity();if(!chat)return notice('请先打开聊天存档');
    let candidates=[];
    try{
      await verifyGlobal();check(chat);const saved=records(),cfg=config();
      candidates=getMessages().map(m=>{
        const id=m.message_id, content=extract(String(m.message??''),cfg);
        return content?{id,key:sourceKey(m),content,chat}:null;
      }).filter(x=>x&&(!saved[x.key]||blocked(x.key))).sort((a,b)=>a.id-b.id);
    }catch(e){return error(e);}
    if(!candidates.length)return notice('未发现尚未归档的历史摘要');
    const box=hostDocument.createElement('div');
    box.innerHTML=`<p class="shiyi-muted">共发现 ${candidates.length} 条未归档摘要。包含已删除或拒绝的摘要（默认不选中）。可逐条勾选、修改标题和正文；确认后按楼层从小到大写入。此操作不会隐藏旧正文。</p><button type="button" id="shiyi-all">全选（含恢复）</button><button type="button" id="shiyi-none">全不选</button><div id="shiyi-history-list"></div>`;
    const list=$('#shiyi-history-list',box);
    candidates.forEach((c,i)=>{
      const row=hostDocument.createElement('section');row.className='shiyi-history-item';
      row.innerHTML=`<label class="shiyi-history-head"><input type="checkbox" class="shiyi-h-check" checked> 第 ${c.id} 楼 ${blocked(c.key)?'· 已删除/拒绝':'· 未导入'}</label><label>标题<input class="shiyi-h-title" maxlength="40"></label><label>摘要<textarea class="shiyi-h-text" rows="4"></textarea></label>`;
      $('.shiyi-h-check',row).checked=!blocked(c.key);
      $('.shiyi-h-title',row).value=summaryTitle(c.content)||`剧情摘要 ${i+1}`;
      $('.shiyi-h-text',row).value=c.content;
      list.append(row);
    });
    $('#shiyi-all',box).onclick=()=>list.querySelectorAll('.shiyi-h-check').forEach(x=>x.checked=true);
    $('#shiyi-none',box).onclick=()=>list.querySelectorAll('.shiyi-h-check').forEach(x=>x.checked=false);
    const choice=await modal('拾忆 · 全量检测与恢复',box,[{label:'取消',value:'cancel'},{label:'确认导入所选',value:'confirm',kind:'primary'}]);
    if(choice!=='confirm')return;
    const selected=[...list.children].map((row,i)=>({candidate:candidates[i],enabled:$('.shiyi-h-check',row).checked,title:$('.shiyi-h-title',row).value.trim(),content:$('.shiyi-h-text',row).value.trim()})).filter(x=>x.enabled&&x.content);
    if(!selected.length)return notice('没有选中有效摘要');
    try{
      const report=await serial(async()=>{
        check(chat);
        // Refresh all selected floors together and write once.
        for(const item of selected)messageCatalog.touch(item.candidate.id);
        const source=messageCatalog.snapshot({reconcile:true});
        const data=vars().shiyi_v01||{},year=storyYear();
        const {records:rows,deletedKeys,archiveUI,restored,skipped}=planSummaryImport(data,selected,
          floor=>{const message=source.get(floor);return message&&sourceKey(message);},
          content=>parseStoryTime(content,year));
        if(restored.size){
          await writeRows(chat,rows,{deletedKeys,archiveUI});
          state.queue=state.queue.filter(q=>!restored.has(q.key));
          for(const key of restored){state.seen.add(key);state.deferred.delete(rows[key].sourceMessage);}
        }
        return {ok:restored.size,skipped};
      });
      notice('历史导入：成功 '+report.ok+' 条，跳过 '+report.skipped+' 条已归档或来源变化的摘要');
    }catch(e){error(e);}
  }
  // 归档必须由用户明确点击确认。只处理已核验来源的连续摘要覆盖段，保留近期消息。
  // 默认不开启自动隐藏；可在此手动归档并恢复。setChatMessages 的实际上下文行为需酒馆端验证。
  // Conservative automatic hiding: assistant messages only, exact archived revision,
  // valid table (including empty object), no protected/starred or pending sources.
  function readFloor(floor){
    const list=api('getChatMessages',String(floor),{hide_state:'all'});
    return Array.isArray(list)?list.find(m=>m.message_id===floor):undefined;
  }
  async function setHidden(chat,floor,key,hidden){
    check(chat);
    const current=readFloor(floor);
    if(!current||sourceKey(current)!==key)return false;
    if(!!current.is_hidden===hidden)return true;
    await api('setChatMessages',[{message_id:floor,is_hidden:hidden}],{refresh:'none'});
    check(chat);
    messageCatalog.touch(floor);
    const updated=readFloor(floor);
    if(!updated||sourceKey(updated)!==key)return false;
    if(!!updated.is_hidden!==hidden)throw Error(`第 ${floor} 楼的隐藏状态未更新`);
    return true;
  }
  function saveHidden(chat,field,owned){
    check(chat);
    saveVars({...vars().shiyi_v01,[field]:{...owned}});
  }
  async function reconcileAutoHide(chat, allowNew=true){
    check(chat);
    const d=vars().shiyi_v01||{}, cfg=config(d), owned={...d.autoHidden};
    const auto=allowNew&&cfg.autoHide&&state.routeScope===chat&&state.routeMode==='unified';
    if(!Object.keys(owned).length&&!auto)return;
    const all=getMessages(), byFloor=new Map(all.map(m=>[m.message_id,m]));
    const cutoff=api('getLastMessageId')-Math.max(12,Number(cfg.keep)*2||12);
    const pending=new Set(state.queue.map(q=>q.id));
    const eligible=(m,key)=>{
      const floor=m.message_id;
      if(floor<=0||floor>cutoff||!d.records?.[key]||d.deletedKeys?.[key]||d.archiveUI?.meta?.[key]?.star||
        pending.has(floor)||state.deferred.has(floor))return false;
      const trace=table(m.message);
      return trace!==null&&(Object.keys(trace).length===0||!!d.weave?.rows?.[key]);
    };
    for(const [id,key] of Object.entries(owned)){
      const floor=Number(id), m=byFloor.get(floor);
      if(!m||sourceKey(m)!==key||auto&&eligible(m,key)&&m.is_hidden)continue;
      if(await setHidden(chat,floor,key,false)){
        delete owned[id];
        saveHidden(chat,'autoHidden',owned);
      }
    }
    if(!auto)return;
    for(const m of all){
      const floor=m.message_id;
      if(generation||m.is_hidden||owned[floor])continue;
      const key=sourceKey(m);
      if(!eligible(m,key))continue;
      owned[floor]=key;
      saveHidden(chat,'autoHidden',owned);
      await setHidden(chat,floor,key,true);
    }
  }
  state.restoreAutoHidden=()=>serial(async()=>{const chat=identity();if(chat)await reconcileAutoHide(chat,false);});
  function archivePlan(){
    const all=(api('getChatMessages',`0-${api('getLastMessageId')}`,{hide_state:'all'})||[]).sort((a,b)=>a.message_id-b.message_id);
    const cfg=config(), last=api('getLastMessageId'), keep=Math.max(1,Number(cfg.keep)||5);
    const protectedFrom=Math.max(0,last-keep*2+1);
    const assistant=all.filter(m=>m.role!=='user'&&!m.is_user&&!m.is_system);
    const confirmed=Object.values(activeRecords(assistant)).filter(r=>
      Number.isInteger(r.sourceMessage)&&r.sourceMessage<protectedFrom);
    // Only prefix up to last verified summary, and only if all detected summaries in that prefix were confirmed.
    const max=confirmed.reduce((floor,row)=>Math.max(floor,row.sourceMessage),-1);
    const confirmedIds=new Set(confirmed.map(r=>r.sourceMessage));
    const unreviewed=assistant.some(m=>m.message_id<=max&&extract(String(m.message??''),cfg)&&!confirmedIds.has(m.message_id));
    const eligible=unreviewed?[]:all.filter(m=>m.message_id<=max&&m.message_id<protectedFrom&&m.is_hidden!==true);
    return {eligible,protectedFrom,confirmed:confirmed.length,unreviewed};
  }
  async function archivePreview(){
    if(state.open)return;
    const chat=identity();if(!chat)return notice('请先打开聊天');
    let plan;try{plan=archivePlan();}catch(e){return error(e);}
    const box=hostDocument.createElement('div');
    box.innerHTML=`<div class="shiyi-stat-grid"><div class="shiyi-stat-card"><strong>${plan.confirmed}</strong><span>已核对摘要</span></div><div class="shiyi-stat-card"><strong>#${plan.protectedFrom}</strong><span>正文保护起点</span></div><div class="shiyi-stat-card"><strong>${plan.eligible.length}</strong><span>可隐藏消息</span></div></div><p class="shiyi-muted">${plan.unreviewed?'检测到未审核摘要，本次禁止归档。':'仅在点击确认后隐藏；原始聊天不删除。请先备份聊天。'}隐藏消息是否从最终模型上下文排除，需要在你的酒馆版本中实际验证。</p>`;
    const options=[{label:'关闭',value:'close'},{label:'恢复本聊天归档',value:'restore'}];
    if(plan.eligible.length)options.push({label:'确认隐藏',value:'archive',kind:'primary'});
    const choice=await modal('拾忆 · 正文归档',box,options);
    if(identity()!==chat)return notice('已切换聊天，取消归档操作');
    if(choice==='archive'){
      try{
        const count=await serial(async()=>{
          check(chat);
          const latest=archivePlan();
          if(latest.unreviewed||latest.eligible.map(sourceKey).join(',')!==plan.eligible.map(sourceKey).join(','))throw Error('消息已变化，请重新预览');
          const owned={...vars().shiyi_v01?.manualHidden};
          let total=0;
          for(const m of latest.eligible){
            const floor=m.message_id,key=sourceKey(m);
            const current=readFloor(floor);
            if(!current||current.is_hidden||sourceKey(current)!==key||owned[floor]&&owned[floor]!==key)continue;
            owned[floor]=key;
            saveHidden(chat,'manualHidden',owned);
            if(await setHidden(chat,floor,key,true))total++;
          }
          return total;
        });
        notice(`已隐藏 ${count} 条旧消息，原文可在归档面板恢复`);
      }catch(e){error(e);}
    }else if(choice==='restore'){
      try{
        const d=vars().shiyi_v01||{};
        const legacy=Array.isArray(d.hiddenByShiyi)&&d.hiddenByShiyi.length>0;
        const legacyNotice=legacy?'。旧版楼层记录缺少来源指纹，可在酒馆核对后手动恢复':'';
        const entries=Object.entries(d.manualHidden||{});
        if(!entries.length)return notice('没有可核对的拾忆归档'+legacyNotice);
        if(!await uiConfirm(`恢复拾忆隐藏且来源一致的 ${entries.length} 条消息？`,{doc:hostDocument,title:'恢复正文归档',confirmText:'恢复'}))return;
        const count=await serial(async()=>{
          check(chat);
          const owned={...vars().shiyi_v01?.manualHidden};
          let total=0;
          for(const [id,key] of entries){
            if(owned[id]!==key||!await setHidden(chat,Number(id),key,false))continue;
            delete owned[id];
            saveHidden(chat,'manualHidden',owned);
            total++;
          }
          return total;
        });
        notice(`已恢复 ${count} 条消息${legacyNotice}`);
      }catch(e){error(e);}
    }
  }
  async function timeline(){
    if(state.open)return;
    const id=identity();if(!id)return;
    const rows=await state.timelineRows();
    check(id);
    const D=hostDocument,box=D.createElement('div'),sort=D.createElement('select'),filter=D.createElement('select'),chapter=D.createElement('select');
    sort.setAttribute('aria-label','时间轴排序');filter.setAttribute('aria-label','叙事时态筛选');
    for(const [v,t] of [['floor','按楼层'],['date','按剧情日期（年份明确优先）'],['stage','阶段回顾']]){
      const option=D.createElement('option');option.value=v;option.textContent=t;sort.append(option);
    }
    for(const [v,t] of [['all','全部时态'],['current','当前剧情'],['other','回忆、倒叙及其他时态']]){
      const option=D.createElement('option');option.value=v;option.textContent=t;filter.append(option);
    }
    chapter.setAttribute('aria-label','剧情章节');
    for(const name of ['',...new Set(rows.map(row=>row.chapter).filter(Boolean))]){
      const option=D.createElement('option');option.value=name;option.textContent=name||'全部章节';chapter.append(option);
    }
    const starLabel=D.createElement('label'),star=D.createElement('input');
    star.type='checkbox';starLabel.append(star,' 仅星标记忆');
    const list=D.createElement('div'),stats=D.createElement('p'),previous=D.createElement('button'),next=D.createElement('button');
    previous.textContent='上一页';next.textContent='下一页';
    let page=0,limit=40;
    const byFloor=timelineOrder(rows);let byDate,stages;
    const makeStages=()=>{
      const byKey=new Map(byFloor.map(r=>[r.sourceKey,r]));
      const projected=Object.fromEntries(byFloor.map(r=>[r.sourceKey,{sourceMessage:r.floor}]));
      const meta=Object.fromEntries(byFloor.map(r=>[r.sourceKey,{chapter:r.chapter}]));
      return chapterGroups(projected,meta,0,[...byKey.keys()]).map(g=>({...g,rows:g.keys.map(k=>byKey.get(k))}));
    };
    const renderSource=(r,item)=>{
      const label=D.createElement('strong');label.textContent='第 '+r.floor+' 楼 · '+r.when+(['当前','现在',''].includes(r.frame)?'':' · '+r.frame);
      const content=D.createElement('p');content.textContent=(r.title||'剧情摘要')+'：'+String(r.content||'').slice(0,160);
      const jumpButton=D.createElement('button');jumpButton.textContent='查看来源';
      jumpButton.onclick=()=>{if(identity()!==id)return;const source=state.provenance('summary',r.sourceKey)?.sources[0];if(source&&state.jumpToSource(source))state.closeModal?.();};
      item.append(label,content,jumpButton);
    };
    const render=()=>{
      if(identity()!==id||state.disposed)return;
      const orderedRows=sort.value==='date'?(byDate||=timelineOrder(rows,true)):byFloor;
      const filtered=orderedRows.filter(r=>(!chapter.value||r.chapter===chapter.value)&&(!star.checked||r.star)&&(filter.value==='all'||(filter.value==='current')===['当前','现在',''].includes(r.frame)));
      const stageMode=sort.value==='stage',pageLimit=stageMode?12:limit;
      const allowed=stageMode?new Set(filtered.map(r=>r.sourceKey)):null;
      const items=stageMode?(stages||=makeStages()).map(g=>({...g,visible:g.rows.filter(r=>allowed.has(r.sourceKey))})).filter(g=>g.visible.length):filtered;
      const pages=Math.max(1,Math.ceil(items.length/pageLimit));page=Math.min(page,pages-1);
      list.replaceChildren();
      for(const r of items.slice(page*pageLimit,(page+1)*pageLimit)){
        const item=D.createElement('div');item.className='shiyi-history-item';
        if(stageMode){
          const heading=D.createElement('strong');heading.textContent=r.title+' · '+r.first+'–'+r.last+' 楼';
          const count=D.createElement('p');count.textContent=r.visible.length+' / '+r.rows.length+' 条记忆 · 原文摘录';item.append(heading,count);
          const samples=[...new Set([r.visible[0],r.visible.find(x=>x.star),r.visible[r.visible.length-1]].filter(Boolean))].sort((a,b)=>a.floor-b.floor);
          for(const source of samples){const snippet=D.createElement('div');renderSource(source,snippet);item.append(snippet);}
        }else renderSource(r,item);
        list.append(item);
      }
      stats.textContent=(stageMode?items.length+' 个阶段 · ':'')+filtered.length+' 条 · 第 '+(page+1)+' / '+pages+' 页'+(sort.value==='date'?' · 年份未知的记录保留楼层顺序':'');
      previous.disabled=page===0;next.disabled=page+1>=pages;
    };
    sort.onchange=filter.onchange=chapter.onchange=star.onchange=()=>{page=0;render();};previous.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
    box.append(sort,filter,chapter,starLabel,stats,list,previous,next);render();
    await modal('拾忆 · 剧情时间轴',box,[{label:'关闭',value:'close'}]);
  }
  async function editMemory(id,key){
    try{check(id);const r=numbered(records())[key];if(!r)return notice('摘要不存在');
    const box=hostDocument.createElement('div');box.className='shiyi-editor';
    box.innerHTML='<label>标题<input maxlength="40"></label><label>完整摘要<textarea rows="16"></textarea></label>';
    const title=$('input',box),content=$('textarea',box);title.value=r.title;content.value=r.content;
    const choice=await modal('拾忆 · 编辑记忆',box,[{label:'取消',value:'cancel'},{label:'保存修改',value:'save',kind:'primary'}]);
    if(choice==='save'){if(!content.value.trim())throw Error('摘要不能为空');await serial(async()=>{check(id);const rows={...records()};if(!rows[key]||blocked(key))throw Error('摘要不存在');currentSource(rows[key].sourceMessage,key);const patch=snapshot(key,rows[key],'编辑前');rows[key]={...rows[key],title:title.value.trim()||r.title,content:content.value,storyTime:parseStoryTime(content.value)};await writeRows(id,rows,patch);});notice('修改成功');}
    if(identity()===id&&!state.open)await manage();
    }catch(e){error(e);}
  }
  async function manage(){
    if(state.open)return;
    const id=identity();if(!id)return;const container=hostDocument.createElement('div');container.className='shiyi-manage';
    const search=hostDocument.createElement('input');search.placeholder='搜索标题、人物、地点、正文';
    const filter=hostDocument.createElement('select');for(const [v,t] of [['all','有效记忆'],['star','星标'],['priority','重点记忆'],['low','简略记忆'],['inactive','非当前剧情版本'],['trash','回收站']]){const o=hostDocument.createElement('option');o.value=v;o.textContent=t;filter.append(o);}
    const stats=hostDocument.createElement('p'),list=hostDocument.createElement('div'),more=hostDocument.createElement('button'),batch=hostDocument.createElement('button');more.textContent='下一页';const previous=hostDocument.createElement('button');previous.textContent='上一页';batch.textContent='删除选中';const limit=40;let page=0,searchTimer=null;const selected=new Set();
    const button=(label,fn)=>{const b=hostDocument.createElement('button');b.textContent=label;b.onclick=async()=>{try{check(id);await fn();}catch(e){error(e);void uiAlert(e.message,{doc:hostDocument,title:'操作失败'});}};return b;};
    async function remove(keys){if(!keys.length||!await uiConfirm(`删除选中的 ${keys.length} 条摘要？可在回收站中恢复。`,{doc:hostDocument,title:'删除摘要',danger:true,confirmText:'移入回收站'}))return;await serial(async()=>{check(id);const next=trashBatch(vars().shiyi_v01||{},id,keys);
      await saveVars(next);
      check(id);
      for(const k of keys)state.seen.add(k);
      changed();});selected.clear();render();}
    const batches=hostDocument.createElement('select');
    batches.setAttribute('aria-label','最近十次删除记录');
    let options=[];
    const recover=button('恢复这批摘要',async()=>{
      const entry=options[batches.selectedIndex];
      if(!entry)return;
      if(!await uiConfirm('恢复本批 '+entry.keys.length+' 条摘要？来源已变或内容冲突的条目将保留在回收站。',{doc:hostDocument,title:'恢复删除记录',confirmText:'核对并恢复'}))return;
      await restoreEntries(entry);
    });
    async function restoreEntries(entry){
      const count=await serial(async()=>{
        check(id);
        const data=vars().shiyi_v01||{};
        for(const key of entry.keys){
          const floor=data.archiveUI?.trash?.[key]?.sourceMessage;
          if(Number.isSafeInteger(floor))messageCatalog.touch(floor);
        }
        const source=messageCatalog.snapshot({reconcile:true});
        const {restored,next}=recoverBatch(data,id,entry,(floor,key)=>{
          const message=source.get(floor);
          return message && sourceKey(message)===key;
        });
        if(!restored.length)return 0;
        check(id);
        await saveVars(next);
        check(id);
        for(const key of restored){
          state.seen.add(key);
          state.deferred.delete(next.records[key].sourceMessage);
        }
        changed();
        return restored.length;
      });
      selected.clear();
      render();
      notice('已恢复 '+count+' 条，跳过 '+(entry.keys.length-count)+' 条。跳过的条目请核对原楼层及版本。');
    }
    function restore(k,r){return restoreEntries({scope:id,time:r.deletedAt,keys:[k]});}
    const clearDrafts=button('清除本聊天本地审核草稿',async()=>{
      if(!await uiConfirm('只删除本聊天的本地审核检查点，不删除原楼层、已归档记忆或其他聊天。当前未提交的编辑稿会丢失，确定继续？',{doc:hostDocument,title:'清除审核草稿',danger:true,confirmText:'清除本地草稿'}))return;
      check(id);
      if(!drafts.clear(id))throw Error('本地审核草稿清除失败');
      for(const candidate of [...state.queue,...state.deferred.values()])if(candidate.chat===id){
        delete candidate.draftTitle;delete candidate.draftContent;
      }
      draftRestoreVersion=undefined;draftStatus='本聊天检查点已清除';
      notice('本聊天本地审核草稿已清除');
    });
    const audit=button('记忆健康中心',async()=>{
      state.closeModal?.();await openHealth(id);
      if(identity()===id&&!state.open)await manage();
    });
    function refreshBatches(data){
      options=availableBatches(data,id);
      batches.replaceChildren();
      for(const entry of options){
        const option=hostDocument.createElement('option');
        option.textContent=new Date(entry.time).toLocaleString()+' · '+entry.keys.length+' 条';
        batches.append(option);
      }
      batches.hidden=recover.hidden=!options.length;
    }
    let priorityMemo;
    const priorityIndex=(view,active)=>{
      const cfg=config(),categories=cfg.weaveKinds||kinds;
      const revision=view.messageRevision==null?null:JSON.stringify([view.messageRevision,view.tableRevision(),view.summaryStats().revision,archiveRevision,categories]);
      if(revision!==null&&priorityMemo?.revision===revision)return priorityMemo.index;
      const ledger=view.ledger(),current=new Set(view.activeDossiers(active));
      const index=createImportanceIndex(active,ledger.entities.filter(row=>current.has(row)),ledger.rows,categories);
      priorityMemo={revision,index};return index;
    };
    const priorityNames={high:'重点',significant:'有结构化线索',normal:'常规',low:'简略'};
    function priorityControl(parent,k,r,meta,index){
      const info=summaryImportance(k,meta,index),label=hostDocument.createElement('label'),select=hostDocument.createElement('select');
      label.append('重要性：'+(!info.manual&&!info.reasons.length?'暂无重点标记':priorityNames[info.level])+(info.reasons.length?'（'+info.reasons.join('、')+'）':'')+' ');
      select.setAttribute('aria-label','第 '+r.sourceMessage+' 楼重要性');
      const labels={auto:'自动评估',high:'重点',normal:'常规',low:'简略'};
      for(const mode of priorityModes){const option=hostDocument.createElement('option');option.value=mode;option.textContent=labels[mode];select.append(option);}
      select.value=priorityModes.includes(meta[k]?.priority)?meta[k].priority:'auto';
      select.onchange=async()=>{
        const value=select.value;select.disabled=true;
        try{
          await serial(async()=>{
            check(id);currentSource(r.sourceMessage,k);
            const data=vars().shiyi_v01||{},a=data.archiveUI||{};
            if(data.deletedKeys?.[k]||!hasOwn(data.records||{},k))throw Error('记忆已失效');
            const next={...a.meta,[k]:{...a.meta?.[k],priority:value}};
            await saveVars({...data,archiveUI:{...a,meta:next}});
            check(id);if(archive().meta?.[k]?.priority!==value)throw Error('重要性未能保存，请重试');
            changed();
          });
          render();
        }catch(e){error(e);render();}
      };
      label.append(select);parent.append(label);
    }
    function render(){if(identity()!==id)return;list.replaceChildren();const data=vars().shiyi_v01||{};refreshBatches(data);const a=data.archiveUI||{},meta=a.meta||{},trash=filter.value==='trash';const view=readMemory(),active=view.summaries(),index=trash||filter.value==='inactive'?new Map():priorityIndex(view,active);const inactive=()=>Object.fromEntries(Object.entries(data.records||{}).filter(([k])=>!hasOwn(active,k)&&!data.deletedKeys?.[k]));const rows=ordered(trash?a.trash||{}:numbered(filter.value==='inactive'?inactive():active));const q=search.value.trim().toLowerCase();const matches=rows.filter(([k,r])=>(filter.value!=='star'||meta[k]?.star)&&(filter.value!=='priority'||summaryImportance(k,meta,index).level==='high')&&(filter.value!=='low'||summaryImportance(k,meta,index).level==='low')&&fuzzy(`${r.title} ${r.content} ${meta[k]?.chapter||''}`,q));stats.textContent=`有效 ${Object.keys(active).length} · 回收站 ${Object.keys(a.trash||{}).length} · 匹配 ${matches.length}`;batch.hidden=trash;page=Math.min(page,Math.max(0,Math.ceil(matches.length/limit)-1));previous.disabled=page===0;more.disabled=(page+1)*limit>=matches.length;stats.textContent+=` · 第 ${page+1}/${Math.max(1,Math.ceil(matches.length/limit))} 页 · 已选 ${selected.size}`;
      for(const [k,r] of matches.slice(page*limit,(page+1)*limit)){const row=hostDocument.createElement('div');row.className='shiyi-history-item';const title=hostDocument.createElement('strong');title.textContent=`${meta[k]?.star?'★ ':''}${r.title} · 第${r.sourceMessage}楼`;const text=hostDocument.createElement('p');text.textContent=r.content;const details=hostDocument.createElement('details');const summary=hostDocument.createElement('summary');summary.textContent='查看完整摘要';details.append(summary,text);row.append(title,details);
        if(trash){row.append(button('恢复',()=>restore(k,r)));}else{const cb=hostDocument.createElement('input');cb.type='checkbox';cb.checked=selected.has(k);cb.style.width='auto';cb.onchange=()=>cb.checked?selected.add(k):selected.delete(k);row.prepend(cb);row.append(button(meta[k]?.star?'取消星标':'星标',()=>{archivePatch({meta:{...archive().meta,[k]:{...meta[k],star:!meta[k]?.star}}});changed();render();}),button('章节',async()=>{const chapter=await uiPrompt('输入章节名称（留空取消归类）：',meta[k]?.chapter||'',{doc:hostDocument,title:'设置章节',placeholder:'章节名称'});if(chapter!==null){archivePatch({meta:{...archive().meta,[k]:{...meta[k],chapter:chapter.trim()}}});changed();render();uiToast('章节已更新',{doc:hostDocument,kind:'success'});}}),button('溯源',()=>{if(jump(r.sourceMessage))state.closeModal?.();else uiToast('请先加载该历史楼层',{doc:hostDocument,kind:'warn'});}),button('编辑',()=>{state.closeModal?.();return editMemory(id,k);}),button('历史',async()=>{state.closeModal?.();const box=hostDocument.createElement('div');for(const v of archive().history?.[k]||[]){const p=hostDocument.createElement('p');p.textContent=v.savedAt+' · '+v.title+'\n'+v.content;box.append(p,button('回退此版本',async()=>{await serial(async()=>{check(id);const rows={...records()};if(!rows[k]||blocked(k))throw Error('记忆已失效');currentSource(rows[k].sourceMessage,k);const patch=snapshot(k,rows[k],'回退前');rows[k]={...rows[k],title:v.title,content:v.content,storyTime:parseStoryTime(v.content)};await writeRows(id,rows,patch);});state.closeModal?.();}));}if(!box.children.length)box.textContent='暂无历史版本';await modal('修改历史',box,[{label:'返回',value:'close'}]);if(identity()===id&&!state.open)await manage();}),button('删除',()=>remove([k])));if(meta[k]?.chapter){const p=hostDocument.createElement('p');p.textContent='章节：'+meta[k].chapter;row.append(p);}}
        if(!trash&&hasOwn(active,k))priorityControl(row,k,r,meta,index);
        list.append(row);}}
    search.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=0;selected.clear();render();},180);};filter.onchange=()=>{clearTimeout(searchTimer);page=0;selected.clear();render();};previous.onclick=()=>{page=Math.max(0,page-1);render();};more.onclick=()=>{page++;render();};batch.onclick=()=>remove([...selected]).catch(error);const priorityHint=hostDocument.createElement('p');priorityHint.className='shiyi-muted';priorityHint.textContent='重要性仅影响凝忆智能 / 深度模式的召回与摘录，星标优先，完整摘要始终保留。';container.append(search,filter,stats,priorityHint,audit,clearDrafts,batch,batches,recover,list,previous,more);render();try{await modal('拾忆 · 剧情档案',container,[{label:'关闭',value:'close'}]);}finally{clearTimeout(searchTimer);}
  }
  async function openHealth(id=identity()){
    if(state.open)return;
    if(!id)return notice('请先打开聊天');
    if(generation)return notice('请在本轮生成完成后检查');
    const D=hostDocument,box=D.createElement('div'),summary=D.createElement('p'),details=D.createElement('div'),indexLine=D.createElement('p'),storageLine=D.createElement('p'),backupLine=D.createElement('p');
    summary.setAttribute('role','status');summary.style.whiteSpace='pre-wrap';
    const refresh=D.createElement('button'),repair=D.createElement('button');
    refresh.textContent='重新检查';repair.textContent='清理并重建派生索引';
    let ticket=0,closed=false,running=false;
    const onScreen=n=>!closed&&n===ticket&&!state.disposed&&identity()===id;
    const kinds={invalid:'格式待核对',oldVersion:'旧剧情版本',missingSource:'来源楼层缺失',unverifiedSource:'来源未能确认',inferredSource:'旧格式，可推断来源',
      duplicate:'重复候选',orphanMetadata:'孤立便签',invalidMetadata:'元数据待核对'};
    const indexLabels={ok:'当前语料版本及全部分片通过结构核验',unverified:'分片结构正常，当前语料版本未能确认',absent:'暂无持久分片（短聊天或尚未预热）',stale:'索引版本较旧，等待自动重建',
      corrupt:'索引结构异常，可清理后重建',changed:'检查期间索引已更新，请重试',unavailable:'存储或后台线程不可用',busy:'后台线程忙或不可用，请稍后检查'};
    const size=bytes=>bytes>=1024*1024?(bytes/(1024*1024)).toFixed(2)+' MiB':Math.ceil(bytes/1024)+' KiB';
    async function run(){
      if(running||closed)return;
      running=true;refresh.disabled=repair.disabled=true;
      const n=++ticket;details.replaceChildren();
      summary.textContent='正在核对当前聊天…';indexLine.textContent='索引：等待检查';backupLine.textContent='本地备份：等待检查';storageLine.textContent='浏览器容量：等待检查';
      try{
        check(id);if(generation)throw Error('请等待本轮生成完成');
        // Explicit inspection only: full source reconciliation is never added to the tick loop.
        const source=messageCatalog.snapshot({forceReconcile:true}), data=vars().shiyi_v01||{};
        check(id);
        const report=inspectMemoryHealth(data,floor=>{const m=source.get(floor);return m&&sourceKey(m);},{trusted:source.trusted});
        const t=report.totals;
        summary.textContent=`共 ${report.recordCount} 条 · 当前版本 ${t.active} · 手动 ${t.manual} · 已删除 ${t.deleted}
旧版本 ${t.oldVersion} · 缺失来源 ${t.missingSource} · 未确认来源 ${t.unverifiedSource}
格式待核对 ${t.invalid} · 可推断旧格式 ${t.inferredSource} · 重复候选 ${t.duplicateGroups} 组
孤立便签 ${t.orphanMetadata} · 元数据异常 ${t.invalidMetadata} · 回收站 ${report.trashCount} · 修订历史 ${report.historyCount}
摘要标题及正文约 ${size(report.textBytes)}（非存储实际占用）`;
        for(const issue of report.issues){
          const row=D.createElement('div');row.className='shiyi-history-item';
          const label=D.createElement('p');label.textContent=(kinds[issue.kind]||issue.kind)+' · '+(Number.isSafeInteger(issue.floor)?'第 '+issue.floor+' 楼 · '+issue.key:issue.key)+(issue.group?' · 重复组 '+issue.group:'');
          row.append(label);
          // For old branch records, do not jump to a different current version as if it were evidence.
          details.append(row);
        }
        if(report.issues.length===120){const hint=D.createElement('p');hint.textContent='最多展示 120 项候选，统计包含全部记录。';details.append(hint);}
        const sourceVersion=state.messageVersion?.(), revision=archiveRevision;
        let expected=null;
        try{const cfg=config();if(cfg.engine==='hybrid'&&state.routeMode==='unified'&&source.trusted)expected=indexRevision(readMemory({source}),cfg);}catch{/* Malformed source records must not hide the diagnostic already computed. */}
        const valid=()=>{check(id);if(!onScreen(n)||generation||sourceVersion!==state.messageVersion?.()||archiveRevision!==revision)throw Error('检查已过期，请重新检查');};
        const safe=async(promise,apply,fallback,timeout=0)=>{
          let timer;
          try{const work=promise();const value=await (timeout?Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('检查超时')),timeout);})]):work);if(onScreen(n))apply(value);}
          catch{if(onScreen(n))fallback();}finally{clearTimeout(timer);}
        };
        await Promise.all([
          safe(()=>retrieval.inspect(id,expected,valid),value=>{try{valid();indexLine.textContent='索引：'+(indexLabels[value?.status]||indexLabels.busy)+(value?.documents!=null?`（${value.documents} 文档 / ${value.pages} 块）`:'')+(value?.status==='corrupt'?' · '+({manifest:'目录元数据',page:'分片'+(value.page??''),count:'文档数',directory:'词项及页引用'})[value.reason]:'');}catch{indexLine.textContent='索引：检查已过期，请重新检查';}},()=>{indexLine.textContent='索引：检查未完成，可稍后重试';}),
          safe(()=>shared.checkpoints?.list(id),rows=>{
            const h=checkpointHealth(rows);
            backupLine.textContent=h.status==='unavailable'?'本地备份：不可用':`本地备份：${h.versions} 份 / 3；可验证 ${h.valid} 份；已核验内容 ${size(h.knownBytes)} / 12 MiB`+(h.status==='corrupt'?'；存在损坏版本，请在备份管理中核对':'');
          },()=>{backupLine.textContent='本地备份：读取失败，原数据未修改';},5000),
          safe(()=>hostWindow.navigator.storage?.estimate?.(),estimate=>{
            const h=storageHealth(estimate);
            storageLine.textContent=h.status==='unavailable'?'浏览器容量：未知':`站点估算容量：${size(h.usage)} / ${size(h.quota)}（${Math.round(h.ratio*100)}%，整个站点而非拾忆专用）`+(h.status==='high'?'；空间紧张，请先导出重要数据':h.status==='warning'?'；建议关注剩余空间':'');
          },()=>{storageLine.textContent='浏览器容量：未知';},5000)
        ]);
        if(onScreen(n)){
          const draft=drafts.read(id);
          let undo;try{undo=restoreJournal.read(id)?'有撤销记录':'暂无';}catch{undo='读取失败，未修改';}
          backupLine.textContent+='；审核草稿 '+(draft.ok?draft.rows.length+' 条':'读取失败')+'；导入撤销 '+undo;
        }
      }catch(e){if(onScreen(n))summary.textContent='检查未完成：'+e.message;}
      finally{if(onScreen(n)){refresh.disabled=repair.disabled=false;}running=false;}
    }
    refresh.onclick=()=>void run();
    repair.onclick=async()=>{
      if(running||closed)return;
      running=true;repair.disabled=refresh.disabled=true;
      try{
        check(id);
        if(!await uiConfirm('只清理当前聊天的派生检索索引和词法缓存。源摘要、旧版本、回收站、备份、世界书、音乐和外观均保留。后续检索自动重建。',{doc:D,title:'安全重建索引',confirmText:'清理派生索引'}))return;
        if(closed)return;check(id);
        repair.disabled=refresh.disabled=true;
        const ok=await state.clearDerivedCaches(id);
        check(id);
        if(!closed){indexLine.textContent=ok?'索引：已清理，后续按需重建':'索引：部分清理未完成，可重试';notice(ok?'已清理派生索引':'索引清理未完整完成');}
      }catch(e){if(!closed)notice('操作失败：'+e.message);}
      finally{running=false;if(!closed){repair.disabled=refresh.disabled=false;}}
    };
    const hint=D.createElement('p');hint.textContent='检查不修改记忆。旧版本和重复候选可能是正常剧情分支；仅可手动清理派生索引。';
    box.append(hint,summary,indexLine,backupLine,storageLine,refresh,repair,details);
    const opened=modal('拾忆 · 数据健康中心',box,[{label:'关闭',value:'close'}]);
    void run();
    try{await opened;}finally{closed=true;ticket++;}
  }
  async function castReview(){
    if(state.open)return;
    const id=identity();if(!id)return;
    const D=hostDocument,box=D.createElement('div'),search=D.createElement('input'),picker=D.createElement('select'),stats=D.createElement('p'),list=D.createElement('div'),more=D.createElement('button'),refresh=D.createElement('button');
    search.placeholder='搜索人物姓名或别名';search.setAttribute('aria-label',search.placeholder);picker.setAttribute('aria-label','选择人物');
    more.textContent='加载更多';refresh.textContent='刷新人物网络';
    let graph,view,limit=30,personLimit=100,selected='',timer;
    const readGraph=()=>{
      check(id);view=readMemory();const ledger=view.ledger(),active=new Set(view.activeDossiers());
      return buildCastNetwork(ledger.entities.filter(row=>active.has(row)),ledger.rows);
    };
    function jumpEdge(edge){
      if(identity()!==id)return;
      const live=readGraph().links.get(edge.id);
      if(!live||live.source!==edge.source||!live.ids.includes(selected))return notice('参与记录已经变更，请刷新');
      const source=view.provenance('table',edge.source)?.sources[0];
      if(source&&jumpToSource(source))state.closeModal?.();
    }
    const render=()=>{
      if(identity()!==id||state.disposed)return;
      list.replaceChildren();
      const person=graph.persons.get(selected);
      if(!person){stats.textContent='暂无匹配的公开人物档案';more.hidden=true;return;}
      const title=D.createElement('strong');title.textContent=person.title;list.append(title);
      const profile=D.createElement('p');
      profile.textContent=Object.entries(person.fields||{}).filter(([key])=>key!=='姓名').map(([key,value])=>key+'：'+(Array.isArray(value)?value.join('、'):String(value))).join('；');list.append(profile);
      const edges=(graph.byPerson.get(selected)||[]).slice().sort((a,b)=>b.floor-a.floor||a.id.localeCompare(b.id));
      stats.textContent=person.title+' · '+edges.length+' 条明确参与记录 · 公开档案，不代表角色知情';
      if(graph.canonical.get(person.title.trim().normalize('NFKC').toLowerCase())===null)stats.textContent+=' · 同名待核对';
      for(const edge of edges.slice(0,limit)){
        const card=D.createElement('div'),label=D.createElement('strong'),text=D.createElement('p'),button=D.createElement('button');card.className='shiyi-history-item';
        label.textContent=edge.row.kind+' · '+edge.row.title;
        text.textContent=castLine(graph,edge)+(edge.row.status?' · 档案当前状态：'+edge.row.status:'');
        button.textContent='查看参与记录来源';button.onclick=()=>{try{jumpEdge(edge);}catch(e){error(e);}};
        card.append(label,text,button);list.append(card);
      }
      more.hidden=edges.length<=limit;
    };
    const peopleMore=D.createElement('button');peopleMore.textContent='加载更多人物';
    const populate=()=>{
      if(identity()!==id||state.disposed)return;
      const q=search.value.trim().normalize('NFKC').toLowerCase();
      const people=[...graph.persons.values()].filter(p=>[p.title,...(Array.isArray(p.fields?.别名)?p.fields.别名:[])].some(v=>String(v).normalize('NFKC').toLowerCase().includes(q)));
      picker.replaceChildren();const shown=people.slice(0,personLimit);
      if(selected&&people.some(p=>p.id===selected)&&!shown.some(p=>p.id===selected))shown.push(graph.persons.get(selected));
      for(const person of shown){
        const option=D.createElement('option');option.value=person.id;option.textContent=person.title;picker.append(option);
      }
      if(!shown.some(p=>p.id===selected))selected=shown[0]?.id||'';
      picker.value=selected;peopleMore.hidden=people.length<=personLimit;render();
    };
    refresh.onclick=()=>{messageCatalog.invalidate();graph=readGraph();populate();};picker.onchange=()=>{selected=picker.value;limit=30;render();};
    search.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{personLimit=100;limit=30;populate();},150);};
    peopleMore.onclick=()=>{personLimit+=100;populate();};more.onclick=()=>{limit+=30;render();};
    box.append(search,picker,peopleMore,refresh,stats,list,more);graph=readGraph();populate();
    let action;try{action=await modal('拾忆 · 人物网络',box,[{label:'关系图',value:'graph',kind:'primary'},{label:'关闭',value:'close'}]);}finally{clearTimeout(timer);}
    if(action==='graph'&&identity()===id)await showTables('graph');
  }
  async function continuityReview(){
    if(state.open)return;
    const id=identity();if(!id)return;
    const D=hostDocument,box=D.createElement('div'),stats=D.createElement('p'),list=D.createElement('div');
    const label=D.createElement('label'),show=D.createElement('input');show.type='checkbox';label.append(show,' 显示已核对');
    const refresh=D.createElement('button'),more=D.createElement('button');refresh.textContent='重新检测';more.textContent='加载更多';
    let limit=30;
    const readReport=()=>{
      check(id);
      const view=readMemory(),ledger=view.ledger(),active=new Set(view.activeDossiers());
      return reviewContinuity(ledger.entities.filter(row=>active.has(row)),ledger.rows,view.archive.conflictReviewed);
    };
    const render=()=>{
      if(identity()!==id||state.disposed)return;
      const report=readReport(),rows=report.issues.filter(row=>show.checked||!row.reviewed);
      stats.textContent='待核对 '+report.pending+' 项 · 共 '+report.total+' 项'+(report.total>200?'（仅显示优先的 200 项）':'')+'。提示不代表错误。标记已核对仅停止提醒，不修改原文或档案。';
      list.replaceChildren();
      const readCurrent=issue=>readReport().issues.find(row=>row.id===issue.id);
      for(const issue of rows.slice(0,limit)){
        const card=D.createElement('div');card.className='shiyi-history-item';
        const title=D.createElement('strong');title.textContent=issue.title+' · '+issue.field+' · '+issue.kind;
        card.append(title);
        for(const point of [issue.first,issue.second].filter(Boolean)){
          const item=D.createElement('p');item.textContent='第 '+point.floor+' 楼'+(point.when?' · '+point.when:'')+'：'+point.value;
          const jumpButton=D.createElement('button');jumpButton.textContent='查看来源';
          jumpButton.onclick=()=>{
            try{
              if(identity()!==id||!readCurrent(issue))return notice('记录已变更，请重新检测');
              const source=readMemory().provenance('table',point.source)?.sources[0];
              if(source&&jumpToSource(source))state.closeModal?.();
            }catch(e){error(e);}
          };
          card.append(item,jumpButton);
        }
        const mark=D.createElement('button');mark.textContent=issue.reviewed?'恢复待核对':'标记已核对';
        mark.onclick=async()=>{
          mark.disabled=true;
          try{
            await serial(async()=>{
              check(id);messageCatalog.invalidate();if(!readCurrent(issue))throw Error('记录已变更，请重新检测');
              const data=vars().shiyi_v01||{},next=updateConflictReview(data.archiveUI?.conflictReviewed,issue.id,!issue.reviewed);
              await saveVars({...data,archiveUI:{...data.archiveUI,conflictReviewed:next}});
              check(id);
              if(JSON.stringify(archive().conflictReviewed)!==JSON.stringify(next))throw Error('核对状态未能保存，请重试');
              changed();
            });
            render();
          }catch(e){error(e);mark.disabled=false;}
        };
        card.append(mark);list.append(card);
      }
      more.hidden=rows.length<=limit;
    };
    const reset=()=>{limit=30;render();};
    show.onchange=reset;refresh.onclick=()=>{messageCatalog.invalidate();reset();};more.onclick=()=>{limit+=30;render();};
    box.append(stats,label,refresh,list,more);render();
    await modal('拾忆 · 记忆一致性核对',box,[{label:'关闭',value:'close'}]);
  }
  async function settings(){
    if(state.open)return;
    const settingsChat=identity();const cfg=config();const el=hostDocument.createElement('div');
    const recentResult=state.weaveResultScope===settingsChat?state.weaveResult:null;
    const knowledgeStillActive=result=>{
      if(!result?.knowledgeEvidence?.length)return true;
      const l=readMemory().ledger();
      return result.knowledgeEvidence.every(item=>
        (!item.viewer||unambiguousViewpoint(l,activeViewpoint(settingsChat))===item.viewer)&&knowledgeEvidenceActive(l,item));
    };
    const worldStillActive=result=>{
      if(!result?.worldEvidence?.length)return true;
      const view=readMemory(),l=view.ledger(),active=new Set(view.activeDossiers());
      const entities=l.entities.filter(row=>active.has(row)),categories=config().weaveKinds||kinds;
      return result.worldEvidence.every(item=>worldEvidenceActive(entities,l.rows,categories,item));
    };
    const plotStillActive=result=>{
      if(!result?.plotStageEvidence?.length)return true;
      const view=readMemory(),l=view.ledger(),active=new Set(view.activeDossiers());
      const entities=l.entities.filter(row=>active.has(row)),categories=config().weaveKinds||kinds;
      return result.plotStageEvidence.every(item=>plotStageEvidenceActive(entities,l.rows,categories,item));
    };
    const resultForChat=knowledgeStillActive(recentResult)&&worldStillActive(recentResult)&&plotStillActive(recentResult)?recentResult:null;
    el.innerHTML='<label>摘要开始标签<input id="shiyi-start"></label><label>摘要结束标签<input id="shiyi-end"></label><label>剧情年份（可选，例：2026；用于补全摘要缺失的年份及星期）<input id="shiyi-year" inputmode="numeric" maxlength="4" placeholder="不确定请留空"></label><p class="shiyi-muted">第一版只支持起止标签。默认不自动隐藏旧正文；手动归档需再次确认。</p>';
    $('#shiyi-start',el).value=cfg.start;$('#shiyi-end',el).value=cfg.end;$('#shiyi-year',el).value=cfg.storyYear||'';
    const w=hostDocument.createElement('div');w.innerHTML='<label>档案记忆模式<select id="weave-mode"><option value="archive">仅归档</option><option value="compact">精简记忆</option><option value="smart">智能记忆</option><option value="deep">深度记忆</option></select></label><label>记忆运行模式<select id="summary-mode"><option value="auto">智能自动（推荐）</option><option value="local">本地超长记忆</option><option value="enhanced">增强超长记忆</option><option value="legacy">简约模式 · 古法总结</option></select></label><label>检索引擎<select id="weave-engine"><option value="hybrid">凝忆 · BM25 + 实体 + 余温</option><option value="classic">原版检索</option></select></label><label>记忆注入预算（估算 Token）<input id="weave-budget" type="number" min="200" max="12000"></label><label><input id="weave-adaptive" type="checkbox"> 自适应预算（凝忆模式，上限为上述预算）</label><p>当前召回：'+(resultForChat?.selected?.length||0)+' 条；估算 '+(resultForChat?.estimate||0)+' Tokens。动态模式包含摘要与档案；旧版模式仅限制档案。摘要召回：'+(resultForChat?.summaries?.length||0)+' 条；显式剧情因果：'+(resultForChat?.causalCount||0)+' 条。</p>';el.append(w);const auto=hostDocument.createElement('label');auto.innerHTML='<input type="checkbox" id="auto-hide"> 自动隐藏已确认的旧 AI 正文（实验；默认关闭）';w.append(auto);const ve=hostDocument.createElement('div');ve.innerHTML='<label><input id="vector-enabled" type="checkbox"> 可选向量检索（剧情将发送到指定服务）</label><label><input id="vector-migration" type="checkbox"> 后台补全历史摘要向量（可能产生 API 费用，默认关闭）</label><label>完整 Embedding URL<input id="vector-url" type="url"></label><label>模型<input id="vector-model"></label><label>API Key<input id="vector-key" type="password" autocapitalize="none" autocomplete="off" spellcheck="false"></label><label><input id="vector-remember" type="checkbox"> 在此设备记住 API Key（本机浏览器存储，非加密；不进入聊天或备份）</label>';w.append(ve);const guide=hostDocument.createElement('details');guide.innerHTML='<summary>免费向量 API 获取指南</summary><p>硅基流动提供免费模型的情况以官方价格页为准。启用后剧情文本将发送至服务商。</p><p><a href="https://cloud.siliconflow.cn/account/ak" target="_blank" rel="noopener noreferrer">获取 API Key</a> · <a href="https://siliconflow.cn/pricing" target="_blank" rel="noopener noreferrer">模型价格</a> · <a href="https://siliconflow.readme.io/reference/createembedding" target="_blank" rel="noopener noreferrer">接口文档</a></p><p>注册、创建密钥、复制到上方，保存设置。</p>';const fill=hostDocument.createElement('button');fill.type='button';fill.textContent='填入硅基流动 BGE-M3 配置';fill.onclick=()=>{$('#vector-url',el).value='https://api.siliconflow.cn/v1/embeddings';$('#vector-model',el).value='BAAI/bge-m3';};guide.append(fill);w.append(guide);const layer=hostDocument.createElement('label');layer.innerHTML='<input type="checkbox" id="memory-layers"> 章节索引与关联召回（实验，保留原始摘要）';w.append(layer);$('#memory-layers',el).checked=cfg.layers;$('#vector-enabled',el).checked=cfg.vectorEnabled;$('#vector-migration',el).checked=cfg.vectorMigration;$('#vector-url',el).value=cfg.vectorUrl;$('#vector-model',el).value=cfg.vectorModel;$('#vector-key',el).value=credentials.get(config().vectorUrl).key;const keyInput=$('#vector-key',el),rememberInput=$('#vector-remember',el),urlInput=$('#vector-url',el);
    let editedScope=credentialScope(cfg.vectorUrl);
    const initialCredential=credentials.get(cfg.vectorUrl);
    keyInput.value=initialCredential.key||credentials.legacy();
    rememberInput.checked=initialCredential.remember;
    const credentialNote=hostDocument.createElement('p');
    credentialNote.textContent=initialCredential.key?(initialCredential.remember?'已在当前设备保存密钥':'当前会话已有密钥'):(keyInput.value?'检测到旧会话密钥，请核对接口后保存':'当前接口未保存密钥');
    ve.append(credentialNote);
    const syncCredential=()=>{
      const scope=credentialScope(urlInput.value);
      if(scope===editedScope)return;
      editedScope=scope;
      const current=credentials.get(urlInput.value);
      keyInput.value=current.key;rememberInput.checked=current.remember;
      credentialNote.textContent=current.key?'已读取此接口的独立密钥':'已切换接口，请填写对应密钥';
    };
    urlInput.addEventListener('change',syncCredential);
    fill.addEventListener('click',syncCredential);
    const vs=hostDocument.createElement('p');vs.textContent=vectorHealth.info({...config(),vectorKey:credentials.get(config().vectorUrl).key})+"；"+migration.info()+"；向量通道："+(vectorLane.busy()?"忙碌":"空闲")+"；"+vector.info()+"；"+retrieval.info();w.append(vs);$('#auto-hide',el).checked=cfg.autoHide;$('#weave-engine',el).value=cfg.engine;$('#weave-adaptive',el).checked=cfg.adaptive;const inspect=hostDocument.createElement('details');const caption=hostDocument.createElement('summary');caption.textContent='查看最近一次准备注入的记忆与召回原因';const pre=hostDocument.createElement('pre');pre.style.whiteSpace='pre-wrap';pre.textContent='召回阶段：'+(resultForChat?.recallStage||'—')+'；证据等级：'+({strong:'较强',limited:'有限',weak:'较弱',none:'无'}[resultForChat?.recallConfidence]||'—')+'\n'+(resultForChat?.details||[]).map(x=>x.id+'：'+x.reason+(x.group?' ['+x.group+']':'')+(x.importance?' · '+({high:'重点',significant:'结构化线索',normal:'常规',low:'简略'}[x.importance]||x.importance):'')+(x.priorityReasons?.length?'（'+x.priorityReasons.join('、')+'）':'')+(x.compressed?' · 分级摘录':'')).join('\n')+'\n\n'+(resultForChat?.content||(recentResult?'认知、状态、剧情阶段或来源已变化，请重新生成后查看':'暂无'));inspect.append(caption,pre);w.append(inspect);$('#summary-mode',el).value=cfg.summaryMode==='unified'?(cfg.vectorEnabled?'enhanced':'local'):cfg.summaryMode;$('#weave-mode',el).value=cfg.weaveMode;$('#weave-budget',el).value=cfg.weaveBudget;const kindsWrap=hostDocument.createElement('div');kindsWrap.className='shiyi-kind-section';const kindsTitle=hostDocument.createElement('div');kindsTitle.className='shiyi-kind-title';kindsTitle.textContent='档案召回类别';const kindsGrid=hostDocument.createElement('div');kindsGrid.className='shiyi-kind-grid';for(const k of kinds){const label=hostDocument.createElement('label');label.className='shiyi-kind-chip';const c=hostDocument.createElement('input');c.type='checkbox';c.value=k;c.checked=cfg.weaveKinds.includes(k);c.dataset.weaveKind='1';const span=hostDocument.createElement('span');span.textContent=k;label.append(c,span);kindsGrid.append(label);}kindsWrap.append(kindsTitle,kindsGrid);w.append(kindsWrap);
    const modeSelect=$('#summary-mode',el);const modeLabel=modeSelect.closest('label');w.prepend(modeLabel);const modeHint=hostDocument.createElement('p');modeLabel.after(modeHint);const adviceLabel=hostDocument.createElement("label"),advice=hostDocument.createElement("input");advice.type="checkbox";advice.checked=cfg.modeAdvice;adviceLabel.append(advice," 智能模式切换建议");modeHint.after(adviceLabel);const advancedIds=['weave-engine','weave-adaptive','auto-hide','memory-layers'];const updateMode=()=>{const simple=modeSelect.value==='legacy',local=modeSelect.value==='local';for(const id of advancedIds)$('#'+id,el).closest('label').hidden=simple;ve.hidden=simple||local;guide.hidden=simple||local;modeHint.textContent=modeSelect.value==='auto'?'自动：小规模古法，超预算后本地超长；向量可选。':simple?'古法总结：完整世界书 + 档案检索，不调用向量服务。':local?'本地超长：使用已有摘要和本地索引。':'增强超长：配置并启用向量服务后增强召回。';};modeSelect.addEventListener('change',updateMode);updateMode();
    if (resultForChat?.knowledgeEvidence?.length) {
      appendMemoryProvenance(hostDocument, inspect, () => {
        if (identity() !== settingsChat || state.weaveResult !== resultForChat || !knowledgeStillActive(resultForChat)) return;
        const view = readMemory();
        const sources = new Map();
        for (const item of resultForChat.knowledgeEvidence) {
          for(const key of item.sourceKeys){
            const source = view.provenance('knowledge', item.id, { sourceKey: key })?.sources[0];
            if (source?.active) sources.set(source.key, source);
          }
        }
        if (sources.size) return {
          origin: 'derived', active: true,
          sources: [...sources.values()].sort((a, b) => a.floor - b.floor),
        };
      }, undefined, '认知事实与授权来源');
    }
    if(resultForChat?.causalEvidence?.length){
      const readCausalSources=()=>{
        if(identity()!==settingsChat||state.weaveResult!==resultForChat)return;
        const view=readMemory(),ledger=view.ledger(),active=new Set(view.activeDossiers());
        const graph=causalGraph(ledger.entities.filter(row=>active.has(row)),ledger.rows,config().weaveKinds||kinds);
        const sources=new Map();
        const pathIds=new Set(resultForChat.causalPath?.edgeIds||[]);
        const pathEdges=resultForChat.causalEvidence.filter(edge=>pathIds.has(edge.id));
        const pathActive=pathEdges.length===pathIds.size&&pathEdges.every(edge=>causalEvidenceActive(graph,edge,ledger.rows));
        for(const edge of resultForChat.causalEvidence){
          if(pathIds.has(edge.id)&&!pathActive)continue;
          if(!causalEvidenceActive(graph,edge,ledger.rows))continue;
          const source=view.provenance('table',edge.source)?.sources[0];
          if(source?.active)sources.set(source.key,source);
        }
        if(sources.size)return {origin:'derived',active:true,sources:[...sources.values()].sort((a,b)=>a.floor-b.floor)};
      };
      appendMemoryProvenance(hostDocument,inspect,readCausalSources,source=>{
        if(!readCausalSources()?.sources.some(r=>r.key===source.key))return false;
        const ok=jumpToSource(source);if(ok)state.closeModal?.();return ok;
      },'剧情因果来源');
    }
    if(resultForChat?.agendaEvidence?.length){
      const readAgendaSources=()=>{
        if(identity()!==settingsChat||state.weaveResult!==resultForChat)return;
        const view=readMemory(),ledger=view.ledger(),active=new Set(view.activeDossiers());
        const entities=ledger.entities.filter(row=>active.has(row)),categories=config().weaveKinds||kinds;
        const sources=new Map();
        for(const item of resultForChat.agendaEvidence){
          if(!agendaEvidenceActive(entities,ledger.rows,categories,item))continue;
          for(const key of item.sources){
            const source=view.provenance('table',key)?.sources[0];
            if(source?.active)sources.set(source.key,source);
          }
        }
        if(sources.size)return {origin:'derived',active:true,sources:[...sources.values()].sort((a,b)=>a.floor-b.floor)};
      };
      appendMemoryProvenance(hostDocument,inspect,readAgendaSources,source=>{
        if(!readAgendaSources()?.sources.some(r=>r.key===source.key))return false;
        const ok=jumpToSource(source);if(ok)state.closeModal?.();return ok;
      },'剧情事项来源');
    }
    if(resultForChat?.worldEvidence?.length){
      const readWorldSources=()=>{
        if(identity()!==settingsChat||state.weaveResult!==resultForChat||!worldStillActive(resultForChat))return;
        const view=readMemory(),sources=new Map();
        for(const item of resultForChat.worldEvidence)for(const key of item.sources){
          const source=view.provenance('table',key)?.sources[0];
          if(source?.active)sources.set(key,source);
        }
        if(sources.size)return {origin:'derived',active:true,sources:[...sources.values()].sort((a,b)=>a.floor-b.floor)};
      };
      appendMemoryProvenance(hostDocument,inspect,readWorldSources,source=>{
        if(!readWorldSources()?.sources.some(r=>r.key===source.key))return false;
        const ok=jumpToSource(source);if(ok)state.closeModal?.();return ok;
      },'当前世界状态来源');
    }
    if(resultForChat?.plotStageEvidence?.length){
      const readPlotSources=()=>{
        if(identity()!==settingsChat||state.weaveResult!==resultForChat||!plotStillActive(resultForChat))return;
        const view=readMemory(),sources=new Map();
        for(const item of resultForChat.plotStageEvidence)for(const key of item.sources){
          const source=view.provenance('table',key)?.sources[0];
          if(source?.active)sources.set(key,source);
        }
        if(sources.size)return {origin:'derived',active:true,sources:[...sources.values()].sort((a,b)=>a.floor-b.floor)};
      };
      appendMemoryProvenance(hostDocument,inspect,readPlotSources,source=>{
        if(!readPlotSources()?.sources.some(r=>r.key===source.key))return false;
        const ok=jumpToSource(source);if(ok)state.closeModal?.();return ok;
      },'剧情线路与阶段来源');
    }
    const viewpointLabel=hostDocument.createElement('label');
    const viewpointInput=hostDocument.createElement('input');
    viewpointInput.maxLength=80;
    viewpointInput.value=viewpoints.get(settingsChat)?.name||'';
    viewpointInput.placeholder='留空时仅使用公开认知';
    viewpointLabel.append('角色认知视角（仅本页面单聊，填写当前角色的准确姓名）',viewpointInput);
    const updateViewpoint=()=>{viewpointLabel.hidden=modeSelect.value==='legacy'||$('#weave-engine',el).value!=='hybrid';};
    modeSelect.addEventListener('change',updateViewpoint);
    $('#weave-engine',el).addEventListener('change',updateViewpoint);
    w.append(viewpointLabel);
    updateViewpoint();
    const estimate=hostDocument.createElement('button');estimate.type='button';estimate.textContent='估算历史向量补全用量';
    const usage=hostDocument.createElement('p');
    const pause=hostDocument.createElement('button');pause.type='button';pause.textContent='暂停补全';
    const resume=hostDocument.createElement('button');resume.type='button';resume.textContent='恢复补全';
    estimate.onclick=async()=>{
      check(settingsChat);
      const records=Object.values(activeRecords());
      const result=migration.estimate(records.map(row=>row.title+' '+row.content));
      const storage=await vectorStore.estimate();
      if(identity()!==settingsChat||!usage.isConnected)return;
      usage.textContent=`最多 ${result.requests} 批 · 约 ${result.estimatedTokens} 估算 Token · ${result.skipped} 条超长或空文本跳过`+
        (storage?` · 此站点剩余约 ${Math.floor(storage.available/1048576)} MiB`:'')+'。实际费用以所选服务计费为准。';
    };
    pause.onclick=()=>{check(settingsChat);migration.pause(true);};
    resume.onclick=()=>{check(settingsChat);vectorHealth.reset();vector.reset();migration.resume();};
    const probe=hostDocument.createElement('button');probe.type='button';probe.textContent='测试向量连接';
    const modelsProbe=hostDocument.createElement('button');modelsProbe.type='button';modelsProbe.textContent='诊断模型列表';
    const probeResult=hostDocument.createElement('pre');probeResult.className='shiyi-vector-diagnostic';probeResult.setAttribute('role','status');
    const copyDiagnostic=hostDocument.createElement('button');copyDiagnostic.type='button';copyDiagnostic.textContent='复制脱敏诊断';copyDiagnostic.disabled=true;
    copyDiagnostic.onclick=async()=>{
      try{await hostWindow.navigator.clipboard.writeText(probeResult.textContent);notice('诊断已复制');}
      catch{const range=hostDocument.createRange();range.selectNodeContents(probeResult);const selection=hostWindow.getSelection();selection.removeAllRanges();selection.addRange(range);notice('请长按复制已选诊断文字');}
    };
    let probeController;
    const runProbe=async kind=>{
      if(probeController)return;
      check(settingsChat);
      syncCredential();
      const candidate={vectorUrl:urlInput.value.trim(),vectorModel:$('#vector-model',el).value.trim(),vectorKey:keyInput.value};
      if(!candidate.vectorUrl||!candidate.vectorModel){probeResult.textContent='请填写接口地址和模型';copyDiagnostic.disabled=true;return;}
      const release=vectorLane.acquire('probe');
      if(!release){probeResult.textContent='向量通道忙碌，请稍后再试';copyDiagnostic.disabled=true;return;}
      if(!vectorLane.beginRequest(release)){release();probeResult.textContent='请求限速，请稍后再试';copyDiagnostic.disabled=true;return;}
      const controller=new AbortController();probeController=controller;
      const timeout=setTimeout(()=>controller.abort(),12000);
      probe.disabled=modelsProbe.disabled=copyDiagnostic.disabled=true;
      probeResult.textContent=kind==='models'?'正在检查模型列表（不发送剧情）…':'正在测试（仅发送固定测试文字，不发送剧情）…';
      try{
        const result=await diagnoseVector(candidate,controller.signal,kind);
        if(probeResult.isConnected){
          probeResult.textContent=result.report+'\n密钥保存模式：'+(rememberInput.checked?'拟保存到本机':'仅当前会话')+(result.ok?'\n请保存设置后开始补全':'');
          copyDiagnostic.disabled=false;
        }
      }finally{clearTimeout(timeout);release();probeController=undefined;probe.disabled=modelsProbe.disabled=false;}
    };
    probe.onclick=()=>void runProbe('embedding');
    modelsProbe.onclick=()=>void runProbe('models');
    ve.append(probe,modelsProbe,probeResult,copyDiagnostic,estimate,pause,resume,usage);
    // Reorganize the existing controls, retaining their IDs, values and handlers.
    el.classList.add('shiyi-settings-simple');
    const D=hostDocument;
    const section=(title,description,open=false)=>{
      const node=D.createElement('details');node.className='shiyi-settings-section';node.open=open;
      const heading=D.createElement('summary');heading.textContent=title;
      const content=D.createElement('div');content.className='shiyi-settings-section-body';
      if(description){const p=D.createElement('p');p.className='shiyi-muted';p.textContent=description;content.append(p);}
      node.append(heading,content);return {node,content};
    };
    const card=D.createElement('section');card.className='shiyi-overview-card';
    const headline=D.createElement('strong'),detail=D.createElement('p'),bar=D.createElement('progress');
    bar.setAttribute('aria-label','历史向量补全进度');
    const actions=D.createElement('div');actions.className='shiyi-overview-actions';actions.append(pause,resume);
    card.append(headline,detail,bar,actions);
    const basic=section('记忆方式','选择拾忆如何保存和召回剧情。其他选项通常无需调整。',true);
    basic.content.append(modeLabel,modeHint);
    const vectorSettings=section('向量记忆服务','可选增强功能。启用后相关剧情将发送至指定服务，可能产生费用。',cfg.vectorEnabled&&(!cfg.vectorUrl||!cfg.vectorModel||!initialCredential.key));
    const conn=section('接口、模型与密钥','只有初次配置或更换服务时需要修改。',!cfg.vectorUrl||!cfg.vectorModel||!initialCredential.key);
    const faults=section('连接诊断与用量','连接失败或需要排查时使用；测试不发送原剧情。');
    const historySettings=section('进阶记忆设置','已按默认策略运行；需要精细调整时再展开。');
    const tags=section('摘要标签与剧情时间','与预设绑定的标签和日期选项，通常保持原值。');
    const recall=section('最近一次记忆召回','查看模型准备使用哪些历史材料。');
    const raw=section('运行技术详情','仅用于排查，不需要每天查看。');
    const labels=(ids)=>ids.map(id=>$('#'+id,el).closest('label'));
    tags.content.append(...labels(['shiyi-start','shiyi-end','shiyi-year']),el.querySelector(':scope > p'));
    conn.content.append(...labels(['vector-url','vector-model','vector-key','vector-remember']),credentialNote,guide,probe);
    faults.content.append(modelsProbe,probeResult,copyDiagnostic,estimate,usage);
    probe.addEventListener('click',()=>{faults.node.open=true;});
    ve.append(conn.node,faults.node);
    vectorSettings.content.append(ve);
    // Keep archive policy and destructive old-message hiding in advanced settings.
    historySettings.content.append(...labels(['weave-mode','weave-engine','weave-budget','weave-adaptive']),adviceLabel,auto,layer,viewpointLabel,kindsWrap,tags.node);
    recall.content.append(...Array.from(w.children).filter(node=>node.tagName==='P'&&node!==vs),inspect);
    raw.content.append(vs);
    // Existing controls are all moved rather than cloned; preserve settings save semantics.
    el.replaceChildren(card,basic.node,vectorSettings.node,historySettings.node,recall.node,raw.node);
    const updateVisibility=()=>{vectorSettings.node.hidden=['legacy','local'].includes(modeSelect.value);};
    modeSelect.addEventListener('change',updateVisibility);updateVisibility();
    const updateOverview=()=>{
      const saved=config(),health=vectorHealth.info({...saved,vectorKey:credentials.get(saved.vectorUrl).key});
      const progress=migration.state(),model=memoryOverview(saved,progress,health,state.routeScope===settingsChat?state.routeProfile:null);
      headline.textContent=model.title;detail.textContent='当前 · '+model.mode+' · '+model.detail;
      bar.hidden=!model.showProgress;if(model.showProgress){bar.max=model.total;bar.value=model.done;}
      pause.hidden=model.action!=='pause';resume.hidden=model.action!=='resume';actions.hidden=!model.action;
      vs.textContent=health+'；'+migration.info()+'；向量通道：'+(vectorLane.busy()?'忙碌':'空闲')+'；'+vector.info()+'；'+retrieval.info();
    };
    updateOverview();
    const progressTimer=setInterval(()=>{if(vs.isConnected&&!hostDocument.hidden)updateOverview();},1000);
    let result;try{result=await modal('拾忆 · 设置',el,[{label:'取消',value:false},{label:'保存',value:true,kind:'primary'}]);}finally{clearInterval(progressTimer);probeController?.abort();}
    if(!result)return;
    try{
      check(settingsChat);
      const start=$('#shiyi-start',el).value.trim(),end=$('#shiyi-end',el).value.trim();
      if(!start||!end)throw Error('标签不能为空');
      const storyYear=$('#shiyi-year',el).value.trim();
      if(storyYear&&!/^[1-9]\d{3}$/.test(storyYear))throw Error('剧情年份需为四位数字，或留空');
      const viewpoint=viewpointLabel.hidden?'':viewpointInput.value.trim();
      if(viewpoint&&(!viewpointName(viewpoint)||viewpointName(viewpoint)!==speakingCharacter(context())))throw Error('角色视角仅支持角色名匹配的当前单聊');
      await saveSettings(settingsChat,{
        ...cfg,start,end,storyYear,modeAdvice:advice.checked,
        layers:$('#memory-layers',el).checked,vectorEnabled:$('#vector-enabled',el).checked,
        vectorMigration:$('#vector-migration',el).checked,vectorUrl:$('#vector-url',el).value.trim(),vectorModel:$('#vector-model',el).value.trim(),
        engine:$('#weave-engine',el).value,adaptive:$('#weave-adaptive',el).checked,
        autoHide:$('#auto-hide',el).checked,summaryMode:$('#summary-mode',el).value,
        weaveMode:$('#weave-mode',el).value,
        weaveBudget:Math.max(200,Math.min(12000,Number($('#weave-budget',el).value)||1800)),
        weaveKinds:[...el.querySelectorAll('[data-weave-kind]:checked')].map(c=>c.value),
      },keyInput.value,rememberInput.checked);
      setViewpoint(settingsChat,viewpoint);
      notice('设置已保存到当前聊天');
    }catch(e){error(e);}
  }
  async function saveSettings(id,settings,key,remember=false){
    return serial(async()=>{
      check(id);
      const before=vars().shiyi_v01||{},previousMode=config(before).summaryMode;
      const next={...config(before),...settings};
      const project=!generation;
      let touched=false;
      try{
        if(project){
          await prepareMemoryRoute(id,getMessages(),next.weaveBudget,false,next);
          if(state.routeMode==='legacy')await reconcileAutoHide(id,false);
        }
        check(id);
        touched=true;
        saveVars({...vars().shiyi_v01,settings:next});
        if(key!==undefined){credentials.save(next.vectorUrl,key,remember);credentials.clearLegacy();}
      }catch(e){
        if(identity()===id&&!state.disposed){
          if(touched){
            const restored={...vars().shiyi_v01};
            if(hasOwn(before,'settings'))restored.settings=before.settings;
            else delete restored.settings;
            saveVars(restored);
          }
          if(project)try{await prepareMemoryRoute(id,getMessages(),undefined,false,config(before));}catch(rollbackError){error(rollbackError);}
        }
        throw e;
      }
      if(next.summaryMode!==previousMode||next.engine!==config(before).engine)retrieval.stop();
      vectorHealth.reset();vector.reset();migration.reset();migrationScope="";
      archiveRevision++;
    });

  }
  function tableView(options = {}){
    const id=identity();if(!id)return;
    const view=readMemory(),ledger=view.ledger(),entities=view.activeDossiers();
    check(id);
    return mountMemoryVisuals({D:hostDocument,ledger,entities,hidden:view.archive.traceHidden||{},
      ...options,valid:()=>!state.disposed&&identity()===id,
      provenance:(kind,key,opts)=>{if(identity()!==id)return;return readMemory().provenance(kind,key,opts)},
      jump:source=>{if(!jumpToSource(source))return false;if(!options.bindSearch)state.closeModal?.();return true;},
    });
  }

  async function showTables(mode) {
    if (state.open) return;
    const view = tableView({filters:{tableVisualMode:mode}});
    if (!view) return;
    try { await modal('拾忆 · 可视化档案', view.element, [{label:'关闭', value:'close'}]); }
    finally { view.destroy(); }
  }
  function openDossier(present, options) {
    if (state.open) return;
    return createDossier({
      D:hostDocument, modal, identity, check, archive, archivePatch, serial,
      jumpSource:jumpToSource, notice, read:readMemory,
    }).open(present, options);
  }
  function ui(){
    state.root?.remove();
    state.style?.remove();
    // Main extension stylesheet is loaded by the host in the extension document.
    if (hostDocument !== document) {
      state.style = hostDocument.createElement('link');
      state.style.rel = 'stylesheet';
      state.style.href = new URL('./style.css', import.meta.url).href;
      hostDocument.head.append(state.style);
    }
    state.root=hostDocument.createElement('div');state.root.id='shiyi-dock';state.root.classList.add('shiyi-collapsed');state.root.innerHTML='<button type="button" class="shiyi-orb" id="shiyi-expand" aria-label="展开拾忆面板" title="展开拾忆" aria-expanded="false"></button><div class="shiyi-dock-content"><button type="button" class="shiyi-collapse" id="shiyi-collapse" aria-label="收起拾忆面板" title="收起">−</button><div class="shiyi-brand">拾忆 · v0.8.13</div><div><button id="shiyi-scan">全量检测</button><button id="shiyi-import">补录 / 恢复</button><button id="shiyi-archive">正文归档</button><button id="shiyi-timeline">时间轴</button><button id="shiyi-review">待审核</button><button id="shiyi-manage">管理</button><button id="shiyi-settings">设置</button></div><div id="shiyi-status">等待聊天加载</div></div>';
    hostDocument.body.append(state.root);
    $('#shiyi-collapse', state.root).innerHTML = icon('right', 18);
    const setCollapsed=(collapsed)=>{state.root.classList.toggle('shiyi-collapsed',collapsed);$('#shiyi-expand',state.root).setAttribute('aria-expanded',String(!collapsed));};
    $('#shiyi-expand',state.root).onclick=()=>setCollapsed(false);
    $('#shiyi-collapse',state.root).onclick=()=>setCollapsed(true);
    $('#shiyi-scan',state.root).onclick=()=>importHistory();
    $('#shiyi-import',state.root).onclick=()=>importHistory();
    $('#shiyi-archive',state.root).onclick=()=>archivePreview();
    $('#shiyi-timeline',state.root).onclick=()=>timeline();
    $('#shiyi-review',state.root).onclick=async()=>{if(state.open)return;const pending=state.queue.shift()||[...state.deferred.values()].find(Boolean);if(pending){state.deferred.delete(pending.id);await review(pending);}else notice('暂无待审核记忆');};
    $('#shiyi-manage',state.root).onclick=()=>manage();
    $('#shiyi-settings',state.root).onclick=()=>settings();
    const tableButton=hostDocument.createElement('button');tableButton.id='shiyi-table';tableButton.textContent='表格档案';$('#shiyi-settings',state.root).before(tableButton);tableButton.onclick=()=>showTables().catch(error);
    const dossierButton=hostDocument.createElement('button');dossierButton.id='shiyi-dossier';dossierButton.textContent='留痕档案';$('#shiyi-settings',state.root).before(dossierButton);dossierButton.onclick=()=>openDossier()?.catch(error);
    const continuityButton=hostDocument.createElement('button');continuityButton.id='shiyi-continuity';continuityButton.textContent='记忆核对';$('#shiyi-settings',state.root).before(continuityButton);continuityButton.onclick=()=>continuityReview().catch(error);
    const stagesButton=hostDocument.createElement('button');stagesButton.id='shiyi-stages';stagesButton.textContent='时间轴 / 阶段回顾';$('#shiyi-settings',state.root).before(stagesButton);stagesButton.onclick=()=>timeline().catch(error);
    const castButton=hostDocument.createElement('button');castButton.id='shiyi-cast';castButton.textContent='人物网络';$('#shiyi-settings',state.root).before(castButton);castButton.onclick=()=>castReview().catch(error);
    state.setCollapsed = setCollapsed;
    state.tableView = tableView;
    state.openDossier = openDossier;
  }
  state.destroy=()=>{
    if(state.disposed)return;
    invalidateGeneration();
    flushDraft();hostWindow.removeEventListener?.('pagehide',flushDraft);
    state.disposed=true;
    clearTimeout(inputWarmTimer);
    hostDocument.removeEventListener?.('input',onDraftInput);
    inputWarmSnapshot=null;
    messageCatalog.destroy();
    retrieval.stop();
    lexicalStore.close();
    migration.reset();
    vector.reset();
    vectorStore.close();
    state.closeModal?.();
    state.root?.remove();
    state.style?.remove();
    if (state.stopOpenCommand) {
      try { state.stopOpenCommand(); } catch (cause) { console.warn('[拾忆] 移除脚本按钮监听失败', cause); }
    }
  };
  try { ui(); } catch(e) { console.error('[拾忆] UI 初始化失败',e); try { hostWindow.alert('拾忆 v0.7 启动失败：'+e.message); } catch(_) {} }
  // 备用入口：酒馆助手脚本按钮，即使悬浮层被主题遮挡也能打开诊断。
  try {
    if (typeof eventOn==='function' && typeof getButtonEvent==='function') {
      const event = getButtonEvent('拾忆·打开面板');
      const openCommand = () => {
        if (state.disposed || shared.flags.memory===false) return;
        try { if(!state.root?.isConnected) ui(); state.setCollapsed(false); notice('通过脚本按钮打开面板'); }
        catch(e) { hostWindow.alert('拾忆面板异常：'+e.message); }
      };
      const subscription = eventOn(event, openCommand);
      if (subscription && typeof subscription.stop === 'function') state.stopOpenCommand = () => subscription.stop();
      else if (typeof eventRemoveListener === 'function') state.stopOpenCommand = () => eventRemoveListener(event, openCommand);
    }
  } catch(e) { console.warn('[拾忆] 脚本按钮绑定失败',e); }
  state.validate=verifyGlobal;
  state.messageVersion=messageCatalog.version;
  state.tick=async task=>{
    const id=identity();
    if(!id||!scanRetry.ready(id)||state.busy||generation)return;
    try{await scan(task);if(identity()===id&&!task?.signal.aborted)scanRetry.success(id);}
    catch(e){
      if(task?.signal.aborted||identity()!==id||state.disposed)return;
      const attempts=scanRetry.fail(id);
      console.warn('[拾忆] 后台任务将自动重试',e);
      if(attempts===1)notice('拾忆后台任务暂时失败，将自动重试');
      throw e;
    }
  };
  state.pending=()=>state.queue.length+state.deferred.size;
  state.diagnostics=()=>{
    const id=identity();
    const prepared=state.weaveResultScope===id?state.weaveResult:null;
    let mode='等待聊天';
    if(id)try{
      const effective=state.routeScope===id?state.routeProfile||state.routeMode:config().summaryMode;
      mode=({legacy:'古法记忆',local:'本地超长记忆',enhanced:'增强超长记忆',unified:'超长记忆'})[effective]||'自动待判定';
    }catch{mode='等待酒馆助手';}
    return {
      '记忆模式':mode,
      '审核草稿检查点':draftStatus,
      '自动记忆备份':shared.autoCheckpointEnabled?.(id)?(checkpointStatus.scope===id?checkpointStatus.message:'等待核对'):'未开启',
      '后台重试':scanRetry.status(id).failures?Math.ceil(scanRetry.status(id).wait/1000)+' 秒后重试':'正常',
      '预算策略':prepared?.budgetReason?prepared.budgetReason+' · '+prepared.budget+' / '+prepared.budgetCeiling:'固定或暂无',
      '最近动态注入':prepared?`${prepared.summaries?.length||0} 条摘要 / ${prepared.estimate||0} 估算 Token（上限 ${prepared.budget}）`:'暂无',
      '场景召回':({direct:'当前输入命中',expanded:'已用近期场景扩查',weak:'线索有限',none:'无有效查询'})[prepared?.recallStage]||'暂无',
      '未结伏笔':prepared?.threadCount??0,
      '剧情因果证据':prepared?.causalCount??0,
      '跨阶段因果路径':prepared?.causalPath?(prepared.causalPath.kind==='bidirectional'?'双向记录，待核对':prepared.causalPath.edgeIds.length+' 条显式边'):'暂无',
      '剧情事项核对':prepared?.agendaCount??0,
      '当前世界状态':prepared?.worldCount??0,
      '剧情线路与阶段':prepared?.plotStageCount??0,
      '本轮记忆核对提示':prepared?.conflictCount??0,
      '重点摘要召回':prepared?.priorityCount??0,
      '明确历史定位':prepared?.historyLocation?.requested?('定位 '+prepared.historyLocation.matched+'/'+prepared.historyLocation.requested+' / 注入 '+prepared.historyReferenceCount+' 条 / 未覆盖候选 '+prepared.historyLocation.omitted):'暂无',
      '分级摘录':prepared?.compressedCount??0,
      '受保护关键历史':prepared?.protectedCount??0,
      '重复摘要跳过':prepared?.duplicateCount??0,
      '仅余温承接':prepared?.echoOnlyCount??0,
      '人物参与关联':prepared?.castCount??0,
      '角色视角':prepared?.viewpoint?`${prepared.viewpoint} · ${prepared.viewpointCount} 条认知`:'公开认知',
      '检索':retrieval.info(),
      '宿主历史读取':`${messageCatalog.metrics().fullReads} 次全量 / ${messageCatalog.metrics().rangeReads} 次分段`,
      '读取完整性':`${messageCatalog.metrics().rejectedReads} 次拒绝异常读取 / ${messageCatalog.metrics().unchangedReconciliations} 次无变化核对`,
      '表格来源读取':memoryData.tableMetrics()?.sourceReads??'—',
      '本地预热':warmStatus,
      '生成前检索耗时':state.recallTiming||'暂无',
      '向量':vector.info(),
    };
  };
  state.prepareGeneration=prepareGeneration;
  state.invalidateGeneration=invalidateGeneration;
  state.setSettings=settings=>saveSettings(identity(),settings);
  state.setViewpoint=name=>setViewpoint(identity(),name);
  state.suspend=async()=>{
    invalidateGeneration();
    clearTimeout(inputWarmTimer);
    inputWarmSnapshot=null;
    retrieval.stop(); vector.reset(); migration.reset();
    flushDraft();state.closeModal?.();
    await state.restoreAutoHidden();
    await state.detach();
    projectedRevision=undefined;
    state.root?.style.setProperty('display','none','important');
  };
  state.resume=()=>{
    projectedRevision=undefined;
    warmKey='';warmCorpusRevision=null;
    state.root?.style.removeProperty('display');
  };
  state.detach=()=>{
    invalidateGeneration();
    return serial(()=>syncWorldbookMounts(api,check,identity(),null));
  };
  state.recallThreads=()=>readMemory().activeDossiers().filter(r=>['事件','伏笔'].includes(r.kind)).map(r=>({id:r.id,kind:r.kind,title:r.title,status:r.status,sources:r.sources||[]}));
  state.recallPeople=()=> [...(archive().dossier||[]),...autoDossier()]
    .filter(r=>r.kind==='人物').map(r=>({id:r.id,title:r.title,sources:r.sources||[]}));
  state.timelineRows=async()=>{
    const id=identity();if(!id)return [];
    const messages=getMessageSource(),source=messages.source;
    const byFloor=source?null:new Map(messages.map(m=>[m.message_id,m]));
    const view=readMemory(messages), meta=view.archive.meta||{},year=storyYear();
    check(id);
    return Object.entries(numbered(view.summaries())).filter(([,r])=>Number.isInteger(r.sourceMessage)).map(([key,r])=>{
      const trace=view.rawTable(source?source.get(r.sourceMessage):byFloor.get(r.sourceMessage));
      const explicit=typeof trace?.时间==='string'?trace.时间:'';
      const when=explicit?(parseStoryDate(explicit,{baseYear:year})?.label||explicit):parseStoryTime(r.content,year)||(r.storyTime?'旧记录（待核对） · '+r.storyTime:'日期未识别');
      return {
        floor:r.sourceMessage,title:r.title,content:r.content,when,
        frame:typeof trace?.叙事时态==='string'?trace.叙事时态.trim():'',
        traceText:JSON.stringify(trace||{}),sourceHash:r.sourceHash||key.split(':')[1],sourceKey:key,
        chapter:meta[key]?.chapter||'',star:!!meta[key]?.star,
      };
    });
  };
  state.provenance = (kind, id) => {
    const scope = identity();
    if (!scope || state.disposed || kind === 'knowledge') return;
    const view = readMemory();
    check(scope);
    return view.provenance(kind, id);
  };
  function jumpToSource(source) {
    if (!source.active || !Number.isSafeInteger(source.floor) || state.disposed || identity() !== source.scope) return false;
    try {
      const message = readFloor(source.floor);
      if (!message || hash(String(message.message ?? '')) !== source.version || blocked(source.key) || identity() !== source.scope) return false;
      return jump(source.floor);
    } catch (cause) {
      error(cause);
      return false;
    }
  }
  state.jumpToSource = jumpToSource;
  state.jump=jump;
  state.backup=async()=>serial(async()=>{
    const id=identity();
    if(!id)return null;
    const {rows}=await readArchive(id);
    check(id);
    const latest=vars().shiyi_v01||{};
    return memoryBackupSnapshot(id,{...latest,records:{...rows,...latest.records}});
  });
  const restoreAccess=()=>({
    getIdentity:chatIdentity,read:()=>vars().shiyi_v01||{},write:saveVars,
    persist:()=>context().saveMetadata?.(),journal:restoreJournal,
  });
  state.restoreBackup=payload=>serial(async()=>{
    try{
      const result=await restoreMemoryBackup(payload,restoreAccess());
      if(result.changed)changed();
      return result;
    }catch(cause){changed();throw cause;}
  });
  state.undoBackup=expected=>serial(async()=>{
    try{return await undoMemoryRestore(expected,restoreAccess());}
    finally{
      projectedRevision=undefined;warmKey='';warmCorpusRevision=null;
      state.reviewRevision=undefined;draftRestoreVersion=undefined;state.seen.clear();
      changed();
    }
  });
  state.openHealth=openHealth;
  state.clearDerivedCaches=(id=identity())=>serial(async()=>{
    if(!id)throw Error('请先打开聊天');
    check(id);if(generation)throw Error('请等待本轮生成完成');
    warmEpoch++;
    warmKey='';warmCorpusRevision=null;warmRetryAt=0;
    const [workerOK,lexicalOK]=await Promise.all([retrieval.clear(id),lexicalStore.clear(id)]);
    check(id);
    vector.reset();
    return workerOK&&lexicalOK;
  });
  return state;
}
