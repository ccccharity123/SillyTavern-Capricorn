import { hasOwn } from './compat.js';
import { variants } from './tiers.js';
import { uiConfirm } from './ui-dialog.js';
export const entries=[
 {identifier:'cap-output-summary-v1',name:'剧情摘要',tag:'summary',content:'每轮正文结束后输出一组 <summary> 与 </summary> 标签。内部以“时间：”及“地点：”记录已知剧情时间与地点，另起一行简洁记录本轮发生的关键事实、行动、关系变化及未完成事项。未知时间或地点可省略；保留世界观原有纪年，不虚构事实。只总结本轮，不复述全部历史。'},
 {identifier:'cap-output-table-v1',name:'随层档案',tag:'table',content:'在摘要之后输出 <table> 与 </table>，内部仅为合法 JSON 对象。只填本轮明确发生的增量事实，无变化字段省略，完全无变化输出 {}。人物使用稳定姓名；别名及关系人物使用字符串数组；别名数组累计；其他数组一旦填写即表示该字段完整当前值，空数组表示明确清空，未知或无变化则省略。关系、事件、物品、伏笔、成长、地点使用稳定名称。伏笔状态可用未解决、发展中、待兑现、暂停、已回收、已兑现、已错过、已失效、已废弃。示例仅供格式参考：<table>{"时间":"十月二十六日上午","人物":[{"姓名":"甲","别名":["阿甲"],"状态":"受伤"}],"关系":[{"名称":"甲与乙","人物":["甲","乙"],"类型":"朋友","变化":"和解"}],"事件":[{"名称":"和解","内容":"解除误会"}],"物品":[{"名称":"怀表","持有者":"乙","变化":"甲赠予乙"}],"伏笔":[{"名称":"信件","状态":"未解决"}]}</table>。禁止 Markdown 围栏、注释及虚构示例事实。'},
 {identifier:'cap-output-bgm-v1',name:'剧情音乐',tag:'bgm',content:'在本轮正文及其他记录之后，按照本轮实际剧情的情绪、人物关系、时代氛围与叙事节奏，从真实已发行、可准确检索的高质量音乐中精选一首。选曲以音乐本身的旋律、编曲、演唱或演奏表现、制作完成度及剧情契合度为先，拒绝敷衍的万能BGM、纯靠歌名联想及为了热门而热门。严格核对当前楼之前最近50个助手剧情楼层中所有已输出的<bgm>：这些楼层使用过的歌曲本轮一律禁止再选；相同作品的译名、大小写、标点差异、现场版、翻唱、混音、重制等不得用于规避去重；即使场景连续、角色主题曲重现，也不例外。若可见历史不足50楼，就检查所有可见历史，不声称已检查不可见内容；不确定是否重复时换一首。只输出真实存在且歌名、歌手/演奏者准确的作品，无法确定则另选。最终严格使用<bgm>歌曲名称 - 歌手名称</bgm>，英文连字符两侧各一空格，不附解释、歌词或链接；无合适且不重复的作品就省略。'}
];

const promptModule = new Map(entries.map(entry => [
  entry.identifier, entry.tag === 'bgm' ? 'music' : 'memory',
]));

// Exact exported V7 identifiers; never rename, overwrite or persist changes to custom prompts.
const v7Modules=new Map([
  ['affc33cd-912c-4a20-b2d9-b26ee96991ec','memory'], // read
  ['80840b94-33a6-4d52-a1c3-e79a86525086','memory'], // summary
  ['74970cd4-fba9-5bcf-8032-254790c81813','memory'], // optional chapter
  ['capricorn-v7-structured-ledger-v1','memory'], // V7.1
  ['d532febb-8a33-4eb5-86f7-0d270d3f71c1','music'],
]);
const equivalentNative=new Map([
  ['cap-output-summary-v1','80840b94-33a6-4d52-a1c3-e79a86525086'],
  ['cap-output-table-v1','capricorn-v7-structured-ledger-v1'],
  ['cap-output-bgm-v1','d532febb-8a33-4eb5-86f7-0d270d3f71c1'],
]);
function promptGroups(settings){
  const order=settings?.prompt_order;
  return Array.isArray(order)?(order.every(p=>typeof p?.identifier==='string')?[{order}]:order):[];
}
function activeIds(group){
  return new Set(Array.isArray(group?.order)?group.order.filter(p=>p?.enabled===true).map(p=>p.identifier):[]);
}
export function presetCompatibility(settings){
  const groups=promptGroups(settings).map((group,index)=>{
    const ids=activeIds(group);
    return {index,v7:ids.has('80840b94-33a6-4d52-a1c3-e79a86525086'),
      structured:ids.has('capricorn-v7-structured-ledger-v1')||ids.has('cap-output-table-v1'),
      duplicates:[...equivalentNative].filter(([id,custom])=>ids.has(id)&&ids.has(custom)).map(([id])=>id)};
  });
  return {v7:groups.some(g=>g.v7),structured:groups.some(g=>g.structured),
    duplicates:[...new Set(groups.flatMap(g=>g.duplicates))],groups};
}

export function createPresetGate() {
  const overridden = new Set();
  function restore() {
    for (const prompt of overridden) {
      if (prompt.enabled === false) prompt.enabled = true;
    }
    overridden.clear();
  }
  function apply(settings, flags) {
    restore();
    if (!Array.isArray(settings?.prompt_order)) return;
    const groups=promptGroups(settings);
    for (const group of groups) {
      if (!Array.isArray(group?.order)) continue;
      const active=activeIds(group);
      for (const prompt of group.order) {
        const module = promptModule.get(prompt?.identifier)||v7Modules.get(prompt?.identifier);
        const duplicate=equivalentNative.has(prompt?.identifier)&&active.has(equivalentNative.get(prompt.identifier));
        if (module && (flags[module] === false||duplicate) && prompt.enabled === true) {
          overridden.add(prompt);
          prompt.enabled = false;
        }
      }
    }
  }
  return { apply, restore };
}
const knowledgeGuidance = {
  summary: '未公开的客观事实及角色的私密看法仅写入随层档案的“认知”，摘要只记录可公开的行动和结果。',
  table: '认知有变化时填“认知”数组。每项用稳定“名称”，区分“客观事实”与“人物认知”（每项包含“人物”“看法”和可选、该人物已知的“主题”）。“公开”用布尔值，只有事实已经公开、可以作为公共认知时才填 true；仅告诉个别人不得标记公开。“知情者”列出明确知道该事实的稳定姓名。知情者和人物认知数组填写当前完整值，空数组清空，未知省略。只改变个别人时用“新增知情者”“移除知情者”姓名数组，或“认知变更”数组（沿用人物、看法、可选主题；空看法仅清除该人的主观认知）。不要同时写完整数组和增量字段。私密内容只写入“认知”。',
};
const narrativeGuidance = {
  summary: '出现明确的倒叙、回忆、未来或假设时，在摘要中标注其时间范围。',
  table: '明示倒叙、回忆、未来或假设时，在档案对象填写“叙事时态”。分段不同可在对应行单独填写，时间保留剧情原文。',
};
const plotGuidance='未完成约定、阶段目标、待办或悬念统一写入“伏笔”，使用稳定“名称”及“类型”（约定、阶段目标、未完成事项、伏笔），明确“状态”，可选“阶段”“目标”“期限”。只记录实际已成立的事项，不预设结局或虚构期限。明确的事件因果可在事件、成长、伏笔中填写“前因事件”“后续事件”字符串数组，引用已发生事件的准确名称；仅相关而无因果用“关联事件”。不确定则省略，空数组清除该关系。';
const causalGuidance='关系发生明确变化时，同样可填写“前因事件”或“后续事件”，引用已发生事件的准确名称。关系变化保留实际状态与原因，不把时间先后或推测当成因果；私密原因仍仅写入认知。';
const castGuidance='多人剧情中，关系、事件、成长及伏笔的“人物”字段使用准确稳定姓名的字符串数组；仅列出明确参与该记录的人。字段一旦填写即为完整当前名单，空数组清除，未知省略。多人关系使用稳定的共同名称，不擅自拆成两两关系；NPC自身目标和进展分别记录。参与事件不等于知道其全部事实，私密知情范围仍由认知记录明确，不通过关系推断。';
const worldGuidance='计划、筹备、进行中、取消与已发生事件必须区分。事件可填“事件阶段”（计划中、进行中、已发生、已取消、未确认），只有剧情明确发生才填写已发生；从计划转为已发生时重新填写实际参与者、结果与因果，不能把计划内容当成事实。角色所在地点、存活状态、物品持有者与关系状态仅记录明确变化；未知省略。';
const stageGuidance='已明确存在的主线、支线与 NPC 独立目标可用“伏笔”记录，类型为“主线”“支线”“NPC目标”或“阶段目标”，使用稳定唯一名称，明确状态（进行中、暂停、已完成、已结束、未确认），可填“阶段”“目标”“阶段进展”“最近行动”；仅记录实际确认的行动和进展。NPC目标仅在公开且明确归属时填“目标人物”（准确姓名），已知归属线路时填“所属线路”（主线或支线准确名称，空数组解除归属）。不要因阶段或分支结束就结束故事，不预设结局，不擅自替角色推进或关闭其他目标。私密目标仅写入认知。';
export const visualLedgerGuidance='【拾忆可视化】扩展从同一增量 JSON 自动绘制分类总表、人物关系图和事件时间轴，不要输出 Markdown 表格、图代码、第二组 JSON 或新的标签。人物初次出现时记录稳定姓名（身份、别名仅明确时填）；关系首次建立或成员实际变化时填稳定名称与完整准确姓名数组，可填类型、状态、变化，未变不重复。多人关系保留同一组，禁止仅凭共处或猜测创建边。关键事件使用稳定且唯一的事件名称、明确事件阶段、实际参与者、内容和结果；事件再次发生用可区分名称。同楼含多个时段时在每个事件记录内填真实已知的时间、叙事时态；时间不明确则省略，不把其他楼层日期、现实时间或计划时间冒充发生日期。未公开事实与私密看法仅入认知。图表是本地派生视图，不改变正史。';
const originalTiers=entries.map(entry=>[entry.content,...variants[entry.tag]]);
const withKnowledge=(original,tag)=>knowledgeGuidance[tag]?`${original}\n\n${knowledgeGuidance[tag]}`:original;
export const tiers=entries.map((entry,index)=>originalTiers[index].map((original,level)=>{
  const guidance=narrativeGuidance[entry.tag];
  const baseline=withKnowledge(original,entry.tag);
  const previous=guidance?baseline+guidance:baseline;
  const content=entry.tag==='table'?previous+'\n'+plotGuidance+'\n'+causalGuidance+'\n'+castGuidance+'\n'+worldGuidance+'\n'+stageGuidance+'\n'+visualLedgerGuidance:previous;
  const tokens=Math.ceil([...content].reduce((total,char)=>total+(/[\u3400-\u9fff]/u.test(char)?1:0.35),0));
  return {...entry,content,level,tokens};
}));
// Recognize previous shipped prompts as built-ins while still protecting custom edits.
const oldKnowledgeTable='认知有变化时填“认知”数组。每项用稳定“名称”，区分“客观事实”与“人物认知”（每项包含“人物”“看法”和可选、该人物已知的“主题”）。“公开”用布尔值，只有已明确向相关人物公开才填 true。“知情者”列出明确知道该事实的稳定姓名。知情者和人物认知数组填写当前完整值，空数组清空，未知省略。私密内容只写入“认知”。';
const isPreviousTable=(original,content)=>{
  const old=original.replace('伏笔状态可用未解决、发展中、待兑现、暂停、已回收、已兑现、已错过、已失效、已废弃。','伏笔状态为未解决、发展中、已回收、已废弃之一。');
  const baseline=old+'\n\n'+oldKnowledgeTable;
  return [old,baseline,baseline+narrativeGuidance.table].includes(content);
};
export const isBuiltInContent=(entry,content)=>{
  const index=entries.findIndex(candidate=>candidate.identifier===entry.identifier);
  return index>=0&&(originalTiers[index].some(original=>original===content||withKnowledge(original,entry.tag)===content||entry.tag==='table'&&isPreviousTable(original,content))||
    tiers[index].some(tier=>{
      const beforeVisual=entry.tag==='table'?tier.content.slice(0,-('\n'+visualLedgerGuidance).length):tier.content;
      const rc20=entry.tag==='table'?beforeVisual.slice(0,-('\n'+stageGuidance).length):beforeVisual;
      const previous=entry.tag==='table'?rc20.slice(0,-('\n'+worldGuidance).length):rc20;
      return tier.content===content||beforeVisual===content||rc20===content||previous===content||entry.tag==='table'&&(previous===content+'\n'+plotGuidance+'\n'+causalGuidance+'\n'+castGuidance||previous===content+'\n'+causalGuidance+'\n'+castGuidance||previous===content+'\n'+castGuidance);
    }));
};
// Preserve unknown fields and support both grouped and flat native order lists.
export function presetShape(p){
 if(!Array.isArray(p?.prompts))throw Error('缺少 prompts 数组；宿主未返回可编辑预设');
 if(!Array.isArray(p.prompt_order))throw Error('缺少 prompt_order 数组；无法安全写入排序');
 const flat=p.prompt_order.length>0&&p.prompt_order.every(x=>typeof x?.identifier==='string');
 const groups=flat?[{order:p.prompt_order}]:p.prompt_order;
 if(!groups.length||groups.some(g=>!Array.isArray(g?.order)))throw Error('无法识别排序分组，请导出预设 JSON');
 return {groups,flat};
}
export function presetTargets(p){const {groups}=presetShape(p);const names=new Map(p.prompts.map(x=>[x.identifier,x.name]));return groups.map((g,i)=>({index:i, label:String(g.character_id??i+1),targets:g.order.filter(x=>!promptModule.has(x.identifier)).map(x=>({id:x.identifier,name:names.get(x.identifier)||x.identifier}))}));}
export function mergePreset(preset,selected,enabled=true,remove=false,placement=null){
 const p=JSON.parse(JSON.stringify(preset));const {groups,flat}=presetShape(p);const ids=new Set(selected.map(e=>e.identifier));
 if([...ids].some(id=>!promptModule.has(id)))throw Error('仅允许修改摩羯座条目');
 if(remove){p.prompts=p.prompts.filter(x=>!ids.has(x.identifier));for(const g of groups)g.order=g.order.filter(x=>!ids.has(x.identifier));}
 else {
 if(placement&&enabled){if(!groups[placement.group])throw Error('排序分组已变化');if(!['before','after','start','end'].includes(placement.side))throw Error('无效插入位置');if(['before','after'].includes(placement.side)&&!groups[placement.group].order.some(x=>x.identifier===placement.anchor&&!ids.has(x.identifier)))throw Error('目标条目已变化');}
 for(const e of selected){const existing=p.prompts.find(x=>x.identifier===e.identifier);if(enabled){if(existing)existing.content=e.content;else p.prompts.push({identifier:e.identifier,name:e.name,role:'system',content:e.content,system_prompt:false,marker:false,injection_position:0,injection_depth:4,injection_order:100,forbid_overrides:false});}}
 for(const [i,g] of groups.entries()){
 if(placement&&enabled){if(i!==placement.group)continue;const old=new Map(g.order.map(x=>[x.identifier,x]));g.order=g.order.filter(x=>!ids.has(x.identifier));let at=placement.side==='start'?0:placement.side==='end'?g.order.length:g.order.findIndex(x=>x.identifier===placement.anchor)+(placement.side==='after'?1:0);g.order.splice(at,0,...selected.map(e=>({...old.get(e.identifier),identifier:e.identifier,enabled:true})));continue;}
 for(const e of selected){const o=g.order.find(x=>x.identifier===e.identifier);if(o)o.enabled=enabled;else if(enabled){let at=g.order.findIndex(x=>x.identifier==='jailbreak');if(at<0)at=g.order.length;g.order.splice(at,0,{identifier:e.identifier,enabled:true});}}
 }}if(flat)p.prompt_order=groups[0].order;return p;
}
export function resolvePresetManager(W){const ctx=W.SillyTavern?.getContext?.();const pm=ctx?.getPresetManager?.('openai')||ctx?.getPresetManager?.();if(!pm||(pm.apiId&&pm.apiId!=='openai')||(typeof pm.getPresetSettings!=='function'&&typeof pm.getCompletionPresetByName!=='function')||typeof pm.savePreset!=='function')throw Error('宿主未提供兼容的聊天补全预设接口');return pm;}
// Only accept complete snapshots; never manufacture missing native ordering.
export function unwrapPreset(raw){
 for(const value of [raw,raw?.preset,raw?.settings,raw?.data,raw?.data?.preset,raw?.data?.settings]){
  try{presetShape(value);return value;}catch{}
 }
 throw Error('未找到完整预设结构；请运行接口诊断或使用 JSON 备用方案');
}
export async function readPreset(pm,name,report=null){
 for(const method of ['getCompletionPresetByName','getPresetSettings']){
  if(typeof pm[method]!=='function')continue;
  try{const raw=await pm[method](name);if(report)report[method]={type:typeof raw,fields:Object.keys(raw??{}).filter(k=>['prompts','prompt_order','preset','settings','data'].includes(k))};const value=unwrapPreset(raw);if(report)report.source=method;return value;}catch{if(report&&!report[method])report[method]={failed:true};}
 }
 throw Error('按名称读取与活动设置均未返回完整预设，请查看接口诊断');
}
// Never force a host preset selection after saving. Some hosts persist before throwing.
export async function savePresetVerifiedRead(pm,name,next){
 let warning='';
 try{await pm.savePreset(name,next);}catch(e){warning=String(e?.message??e);}
 let actual;
 try{actual=await readPreset(pm,name);}catch(e){throw Error('保存结果无法确认，请手动切回原预设检查，不要重复写入：'+(warning||e.message));}
 const expected=JSON.stringify([next.prompts,next.prompt_order]);
 if(JSON.stringify([actual.prompts,actual.prompt_order])!==expected)throw Error('保存结果与预期不一致，请手动检查原预设：'+warning);
 return {actual,warning};
}
// Inspect descriptors only: never serialize values or invoke unknown methods/getters.
function interfaceShape(obj, depth=0, seen=new WeakSet(), budget={left:180}){
 if(!obj || typeof obj!=='object')return {type:typeof obj};
 if(seen.has(obj)||budget.left--<=0)return {type:'limited'};seen.add(obj);
 if(Array.isArray(obj))return {type:'array',length:obj.length};
 const fields={},methods=[];let cursor=obj;
 const safeKey=k=>/^[a-zA-Z_$][a-zA-Z0-9_$]{0,63}$/.test(k)&&! /key|secret|token|password|credential|authorization|cookie|chat|message|character/i.test(k);
 for(let level=0;cursor&&cursor!==Object.prototype&&level<3;level++,cursor=Object.getPrototypeOf(cursor)){
  for(const [k,d] of Object.entries(Object.getOwnPropertyDescriptors(cursor)).slice(0,100)){
   if(!safeKey(k)||k==='constructor')continue;
   if(typeof d.value==='function'){if(!methods.includes(k))methods.push(k);continue;}
   if(level||hasOwn(fields,k))continue;
   const v=d.value;fields[k]=d.get?{type:'accessor'}:depth<2&&/preset|prompt|order|settings|data|config|manager|openai/i.test(k)?interfaceShape(v,depth+1,seen,budget):{type:Array.isArray(v)?'array':typeof v};
  }
 }
 return {type:'object',fields,methods};
}
export async function presetDiagnostics(W){
 const report={version:'4.3.1-dev.6',context:false,manager:false,readable:false};
 try{const ctx=W.SillyTavern?.getContext?.();report.context=!!ctx;report.contextInterface=interfaceShape(ctx);const pm=ctx?.getPresetManager?.('openai')||ctx?.getPresetManager?.();report.manager=!!pm;report.managerInterface=interfaceShape(pm);if(!pm)return report;const name=pm.getSelectedPresetName?.();report.selected=!!name;
 if(typeof pm.getPresetSettings==='function'){try{report.returnInterface=interfaceShape(await pm.getPresetSettings(name));}catch{}}
 report.readPaths={};try{await readPreset(pm,name,report.readPaths);report.readable=true;}catch{}
 report.writeMethod=typeof pm.savePreset==='function';report.refreshMethod=typeof pm.selectPreset==='function';
 }catch{report.probeFailed=true;}
 return report;
}
export function mountPresetControls(settings,W,D){const box=D.createElement('section');box.className='cap-backup';const add=(tag,txt,parent=box)=>{const x=D.createElement(tag);x.textContent=txt;parent.append(x);return x;};add('h4','预设适配');add('p','剧情摘要与随层档案需搭配拾忆；剧情音乐需搭配声屿。安装自动启用条目，不自动开启模块。V7.1/V7.2 原生纪要、随层档案与 BGM 条目已支持生成期联动；无需重复安装对应内置条目。Token 为估算，非 Gemini 实测。请先备份。');const current=add('p','');const get=()=>{const pm=resolvePresetManager(W);const name=pm.getSelectedPresetName();if(!name)throw Error('请先选择预设');return {pm,name};};const refresh=()=>{try{current.textContent='当前预设：'+get().name;}catch(e){current.textContent=e.message;}};refresh();const status=add('p','');let busy=false;async function install(selected,enabled=true,remove=false){if(busy)return;busy=true;status.textContent="正在读取当前预设…";try{const {pm,name}=get();const old=await readPreset(pm,name);const placement=enabled&&!remove?{group:Number(group.value),anchor:target.value,side:side.value}:null;if(placement&&loadedName!==name)throw Error('请刷新当前预设条目');if(placement&&JSON.stringify(presetTargets(old))!==loadedTargets)throw Error('预设排序已变化，请刷新');const modified=enabled&&selected.some(e=>{const x=old.prompts?.find(p=>p.identifier===e.identifier);return x&&!isBuiltInContent(e,x.content);});if(!await uiConfirm(`${remove?'彻底删除':enabled?'安装/更新并启用':'停用'} ${selected.map(e=>e.name).join('、')}？\n当前预设：${name}\n摘要与档案需搭配拾忆，音乐需搭配声屿。${modified?'\n检测到自定义内容，继续将覆盖该条目。':''}`,{doc:D,title:'确认预设操作',danger:remove,confirmText:remove?'彻底删除':'确认执行'})){status.textContent='已取消';return;}if(pm.getSelectedPresetName()!==name)throw Error('预设已切换');const next=mergePreset(old,selected,enabled,remove,placement);status.textContent='正在保存…';const {actual,warning}=await savePresetVerifiedRead(pm,name,next);const actualGroups=presetShape(actual).groups;if(!selected.every(e=>remove?!actual.prompts?.some(p=>p.identifier===e.identifier)&&actualGroups.every(g=>!g.order.some(p=>p.identifier===e.identifier)):(!enabled||actual.prompts?.some(p=>p.identifier===e.identifier&&p.content===e.content))&&actualGroups.filter((g,i)=>!placement||i===placement.group).every(g=>enabled?g.order.some(p=>p.identifier===e.identifier&&p.enabled):!g.order.some(p=>p.identifier===e.identifier&&p.enabled))))throw Error('保存后未能验证活动预设，请重新选择预设或查看宿主日志');if(placement&&JSON.stringify(actualGroups[placement.group]?.order.map(x=>x.identifier))!==JSON.stringify(presetShape(next).groups[placement.group].order.map(x=>x.identifier)))throw Error('保存后排序未通过验证');status.textContent='已保存并验证：'+name+(warning?'；宿主保存时报告异常，请手动重新选择原预设：'+warning:'；如原生面板未刷新，请手动重新选择原预设');await loadTargets();}catch(e){status.textContent='操作失败：'+e.message;W.toastr?.error?.(status.textContent);}finally{busy=false;}}let loadedName='',loadedTargets='',targetGroups=[];const group=add('select','');const target=add('select','');const side=add('select','');for(const [v,t] of [['after','目标之后'],['before','目标之前'],['start','分组开头'],['end','分组末尾']]){const o=add('option',t,side);o.value=v;}const fillTargets=()=>{const previous=target.value;target.replaceChildren();for(const t of targetGroups[Number(group.value)]?.targets||[]){const o=add('option',t.name,target);o.value=t.id;}if([...target.options].some(o=>o.value===previous))target.value=previous;};group.onchange=fillTargets;async function loadTargets(){try{const {pm,name}=get();const data=await readPreset(pm,name);targetGroups=presetTargets(data);loadedName=name;loadedTargets=JSON.stringify(targetGroups);const previous=group.value;group.replaceChildren();for(const g of targetGroups){const o=add('option','排序分组 '+g.label,group);o.value=g.index;}if(targetGroups.some(g=>String(g.index)===previous))group.value=previous;fillTargets();const compatibility=presetCompatibility(data);current.textContent='当前预设：'+name+' · 已读取条目'+(compatibility.groups.some(g=>g.v7)?' · '+compatibility.groups.map(g=>'分组'+(g.index+1)+'：'+(g.v7?'V7纪要':'未启用V7纪要')+' / '+(g.structured?'随层档案':'无随层档案')+(g.duplicates.length?' / '+g.duplicates.length+'项生成期避重':'')).join('；'):'');}catch(e){loadedName='';group.replaceChildren();target.replaceChildren();current.textContent='读取失败：'+e.message;}}const reload=add('button','刷新预设条目');reload.type='button';reload.onclick=loadTargets;void loadTargets();const picks=[];const total=add('p','');const update=()=>{total.textContent='当前所选合计：≈'+picks.filter(p=>p.check.checked).reduce((n,p)=>n+p.get().tokens,0)+' Tokens';};for(const list of tiers){const row=add('div','');const check=add('input','',row);check.type='checkbox';check.checked=true;add('strong',list[0].name+' · '+(list[0].tag==='bgm'?'声屿':'拾忆'),row);const select=add('select','',row);list.forEach((e,i)=>{const o=add('option',['短版','中等版','详实版'][i]+' · ≈'+e.tokens+' Tokens',select);o.value=i;});select.value='1';const get=()=>list[Number(select.value)];const preview=add('details','',row);add('summary','预览提示词',preview);const pre=add('pre',get().content,preview);pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:45vh;overflow:auto;';select.onchange=()=>{pre.textContent=get().content;update();};check.onchange=update;const b=add('button','插入/移动并启用',row);b.type='button';b.onclick=()=>install([get()]);const copy=add('button','复制提示词',row);copy.type='button';copy.onclick=async()=>{try{await W.navigator.clipboard.writeText(get().content);status.textContent='已复制提示词';}catch{preview.open=true;status.textContent='无法访问剪贴板，请手动复制预览内容';}};const del=add('button','删除条目',row);del.type='button';del.onclick=()=>install([get()],false,true);picks.push({check,get});}update();const all=add('button','插入所选并启用保存');all.type='button';all.onclick=()=>{const chosen=picks.filter(p=>p.check.checked).map(p=>p.get());if(chosen.length)install(chosen);else status.textContent='请至少选择一个条目';};const off=add('button','停用已安装条目');off.type='button';off.onclick=()=>install(entries,false);const del=add('button','删除全部摩羯座条目');del.type='button';del.onclick=()=>install(entries,false,true);const diag=add('button','接口诊断');diag.type='button';diag.onclick=async()=>{diagnostic.textContent=JSON.stringify(await presetDiagnostics(W),null,2);};const diagnostic=add('pre','');diagnostic.style.whiteSpace='pre-wrap';
 const offline=add('details','');add('summary','JSON 备用方案（需手动导入酒馆）',offline);const file=add('input','',offline);file.type='file';file.accept='.json,application/json';const og=add('select','',offline),ot=add('select','',offline),os=add('select','',offline);for(const [v,t] of [['after','目标之后'],['before','目标之前'],['start','分组开头'],['end','分组末尾']]){const o=add('option',t,os);o.value=v;}let source=null,groups=[];const fill=()=>{ot.replaceChildren();for(const t of groups[Number(og.value)]?.targets||[]){const o=add('option',t.name,ot);o.value=t.id;}};og.onchange=fill;file.onchange=async()=>{source=null;og.replaceChildren();ot.replaceChildren();try{source=JSON.parse(await file.files[0].text());groups=presetTargets(source);for(const g of groups){const o=add('option','排序分组 '+g.label,og);o.value=g.index;}fill();status.textContent='已读取 JSON；不会修改原文件';}catch(e){source=null;status.textContent='JSON 读取失败：'+e.message;}};const exportBtn=add('button','导出已启用条目的预设副本',offline);exportBtn.type='button';exportBtn.onclick=()=>{try{if(!source)throw Error('请先选择预设 JSON');const chosen=picks.filter(p=>p.check.checked).map(p=>p.get());if(!chosen.length)throw Error('请勾选条目');const next=mergePreset(source,chosen,true,false,{group:Number(og.value),anchor:ot.value,side:os.value});const url=W.URL.createObjectURL(new W.Blob([JSON.stringify(next,null,2)],{type:'application/json'}));const a=D.createElement('a');a.href=url;a.download='Capricorn-preset.json';box.append(a);a.click();a.remove();W.setTimeout(()=>W.URL.revokeObjectURL(url),30000);status.textContent='已请求导出副本，请在酒馆手动导入';}catch(e){status.textContent=e.message;}};settings.append(box);}
