import {isPlotStage,plotStageOverview} from './plot-stage.js?v=4.8.0-rc.21';
import {latestStoryClock,deadlineHint} from './story-calendar.js?v=4.8.0-rc.18';
import {indexDossierLinks} from './dossier-links.js?v=4.8.0-rc.20';
import { hasOwn } from './compat.js';
import {fuzzy} from './traces.js';
import {plotTypes,plotType,openAgenda,indexPlotLinks} from './plot-links.js?v=4.8.0-rc.21';
import {threadStatus,threadStatusOptions} from './thread-status.js?v=4.8.0-rc.21';
import { appendMemoryProvenance } from './memory-provenance.js';
import { icon } from './icons.js';

export function createDossier({D,modal,identity,check,archive,archivePatch,serial,jumpSource,notice,read}) {
 const kinds=['人物','关系','伏笔','事件','成长','物品','地点'];
 const statuses=threadStatusOptions;
 const el=(tag,parent,text)=>{const n=D.createElement(tag);if(text!=null)n.textContent=text;parent?.append(n);return n;};
 const manual=()=>archive().dossier||[];
 const live=()=>read().dossierSources();
 async function edit(id,old={},seed=''){
  check(id);const box=el('div');box.className='shiyi-editor';
  const field=(label,tag,value,options)=>{const l=el('label',box,label),n=el(tag,l);if(options)for(const v of options){const o=el('option',n,v);o.value=v;}n.value=value||'';return n;};
  const kind=field('档案类型','select',old.kind||'人物',kinds),title=field('名称 / 事件标题','input',old.title),people=field('涉及人物（可填写多人）','input',old.people),status=field('伏笔状态','select',old.status||statuses[0],[...new Set([...statuses,...(old.status?[old.status]:[])])]),body=field('身份、别名、关系变化或事件详情','textarea',old.body||seed);body.rows=9;
  const type=field('事项类型','select',plotType(old)||'伏笔',plotTypes);
  const deadline=field('剧情期限（可选，填写明确剧情日期或原文约定）','input',old.deadline||old.fields?.期限||'');
  const showType=()=>{type.closest('label').hidden=deadline.closest('label').hidden=kind.value!=='伏笔';};
  kind.addEventListener('change',showType);showType();
  const sources=el('details',box);el('summary',sources,'关联正史记忆（可多选）');const selected=new Set(old.sources||[]);const valid=live();for(const [k,r] of valid){const l=el('label',sources);l.className='shiyi-history-head';const c=el('input',l);c.type='checkbox';c.checked=selected.has(k);c.onchange=()=>c.checked?selected.add(k):selected.delete(k);el('span',l,`${r.sourceMessage}楼 · ${r.title}`);}
  const result=await modal('留痕 · 编辑档案',box,[{label:'取消',value:'cancel'},{label:'保存',value:'save',kind:'primary'}]);if(result!=='save')return;
  if(!title.value.trim()){notice('档案名称不能为空');return;}
  await serial(async()=>{check(id);const current=manual();const row={id:old.id||globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,kind:kind.value,title:title.value.trim(),people:people.value.trim(),status:status.value,...(kind.value==='伏笔'?{plotType:type.value,...(deadline.value.trim()?{deadline:deadline.value.trim()}:{})}:{}),body:body.value.trim(),sources:[...selected],updatedAt:new Date().toISOString()};archivePatch({dossier:[...current.filter(r=>r.id!==row.id),row]});});
 }
 async function open(present = modal, options = {}) {
  const {bindSearch, setCount, filters, active = () => true} = options;
  const id = identity();
  if (!id) return;
  while (identity() === id && active()) {
   const box = el('div');
   const toolbar = el('div', box);
   toolbar.className = 'shiyi-view-controls';
   const search = el('input', bindSearch ? null : toolbar);
   search.placeholder = '搜索人物、关系、伏笔、事件';
   search.setAttribute('aria-label', search.placeholder);
   const filter = el('select', toolbar);
   filter.setAttribute('aria-label', '档案筛选');
   for (const kind of ['全部', ...kinds, '待兑现伏笔', '未完成事项总览', '阶段目标', '未兑现约定', '暂停伏笔', '已结伏笔', '状态待核对', '主线', '支线', 'NPC目标', '已结束线路', '长期未更新', '线路状态待核对', '来源失效']) el('option', filter, kind).value = kind;
   const agendaStats=el('p',box);agendaStats.className='shiyi-muted';
   const list = el('div', box);
   list.className = 'shiyi-dossier-rows';
   let action = null, finishView;
   const savedFilter = filters && filters.dossier;
   if (savedFilter && Array.from(filter.options).some(option => option.value === savedFilter)) filter.value = savedFilter;
   const view = read();
   check(id);
   const manualRows = view.archive.dossier || [];
   const manualIds = new Set(manualRows.map(row => row.id));
   const ledger = view.ledger();
   const summaries = view.summaries();
   const rows = [...manualRows, ...ledger.entities.filter(row => !manualIds.has(row.id))];

   const isActive = row => (row.sources || []).length > 0 && (row.sources || []).every(key => hasOwn(ledger.rows, key) || hasOwn(summaries, key));
   const derived=ledger.entities.filter(row=>!manualIds.has(row.id));
   const links = indexDossierLinks(derived, isActive,{reciprocal:true});
   const plotLinks=indexPlotLinks(derived,isActive,key=>hasOwn(ledger.rows,key));
   const agenda=openAgenda(rows,row=>!(row.sources||[]).some(key=>!hasOwn(ledger.rows,key)&&!hasOwn(summaries,key)));
   const pendingIds=new Set(agenda.map(row=>row.id));
   const stages=plotStageOverview(derived,ledger.rows);
   const clock=latestStoryClock(ledger.rows);
   agendaStats.textContent='未完成 '+agenda.length+' 项 · 阶段目标 '+agenda.filter(row=>plotType(row)==='阶段目标').length+' · 约定 '+agenda.filter(row=>plotType(row)==='约定').length+(clock?' · 截至第 '+clock.floor+' 楼 '+clock.label:'')+' · 长期未更新 '+stages.stale.size+' 项';
   let limit = 40;
   function render(reset = true) {
    if (reset) limit = 40;
    let matched = 0;
    if (identity() !== id) return;
    list.replaceChildren();
    const query = search.value.toLowerCase();
    const pins = archive().weavePins || [];
    for (const row of rows) {
     if (!fuzzy(`${row.title} ${row.people} ${row.body} ${row.status}`, query)) continue;
     const stale = (row.sources || []).some(key => !hasOwn(ledger.rows, key) && !hasOwn(summaries, key));
     const stage=threadStatus(row.status);
     const matchesStage=row.kind==='伏笔'&&({'待兑现伏笔':stage==='active','暂停伏笔':stage==='paused','已结伏笔':['resolved','closed'].includes(stage),'状态待核对':stage==='unknown'})[filter.value];
     const matchesAgenda=pendingIds.has(row.id)&&({'未完成事项总览':true,'阶段目标':plotType(row)==='阶段目标','未兑现约定':plotType(row)==='约定'})[filter.value];
     const matchesPlot=({'主线':plotType(row)==='主线','支线':plotType(row)==='支线','NPC目标':plotType(row)==='NPC目标','已结束线路':['主线','支线'].includes(plotType(row))&&['closed','resolved'].includes(stages.verified.get(row.id)),'长期未更新':stages.stale.has(row.id),'线路状态待核对':isPlotStage(row)&&row.auto===true&&!stages.verified.has(row.id)})[filter.value];
     if (filter.value !== '全部' && filter.value !== row.kind && !(filter.value === '来源失效' && stale) && !matchesStage && !matchesAgenda && !matchesPlot) continue;
     matched++;
     if (matched > limit) continue;
     const pinned = pins.includes(row.id);
     const card = el('div', list);
     card.className = 'shiyi-history-item cap-dossier-card';
     if (pinned) card.dataset.pinned = 'true';
     if (stale) card.dataset.stale = 'true';

     const meta = el('div', card);
     meta.className = 'cap-dossier-meta';
     const kindTag = el('span', meta, row.kind);
     kindTag.className = 'cap-dossier-kind';
     if (row.auto) {
      const autoTag = el('span', meta, '随层提取');
      autoTag.className = 'cap-dossier-tag';
     }
     if(plotType(row)&&plotType(row)!=='伏笔'){const typeTag=el('span',meta,plotType(row));typeTag.className='cap-dossier-tag';}
     if (row.kind === '伏笔' && row.status) {
      const statusTag = el('span', meta, row.status);
      statusTag.className = 'cap-dossier-status';
      statusTag.dataset.status = row.status;
     }
     if(stages.stale.has(row.id)){const tag=el('span',meta,'长期未更新 · 待核对');tag.className='cap-dossier-tag';}
     if (stale) {
      const staleTag = el('span', meta, '来源失效');
      staleTag.className = 'cap-dossier-stale';
     }

     const titleEl = el('strong', card, row.title);
     titleEl.className = 'cap-dossier-title';

     const due=row.fields?.期限||row.deadline;
     if(plotType(row)&&typeof due==='string'&&due.trim()){
      const hint=pendingIds.has(row.id)?deadlineHint(due,clock):'';
      const deadlineText=el('p',card,'剧情期限 '+due+(hint?' · '+hint:''));
      deadlineText.className='shiyi-muted';
     }
     if (row.people) {
      const peopleEl = el('div', card);
      peopleEl.className = 'cap-dossier-people';
      peopleEl.innerHTML = icon('users', 13);
      peopleEl.append(D.createTextNode(row.people));
     }

     if (row.body) {
      const bodyEl = el('p', card, row.body);
      bodyEl.className = 'cap-dossier-body';
     }

     const origin = manualIds.has(row.id) ? 'manual' : 'derived';
     appendMemoryProvenance(D, card, () => identity() === id && view.provenance(
      row.kind === '伏笔' ? 'foreshadow' : 'dossier', row.id, { origin }), jumpSource);

     const events=row.relationshipTimeline||row.stateTimeline;
     if (!stale && !manualIds.has(row.id) && events?.length) {
      const timeline = el('details', card);
      timeline.className = 'cap-dossier-subbox cap-rel-box';
      el('summary', timeline, `${row.kind==='关系'?'关系演变':row.kind==='伏笔'?'伏笔进展':row.kind==='成长'?'成长轨迹':row.kind==='人物'?'人物状态':row.kind==='物品'?'物品流转':'事件变化'} · ${events.length} 条`);
      timeline.addEventListener('toggle', () => {
       if (!timeline.open || timeline.dataset.loaded || identity() !== id || !active()) return;
       timeline.dataset.loaded = 'true';
       const items = el('div', timeline);
       items.className = 'cap-rel-timeline';
       let offset = events.length;
       const more = el('button', timeline, '查看更早记录');
       more.type = 'button';
       more.className = 'cap-dossier-submore';
       const page = () => {
        if (identity() !== id || !active()) return;
        const start = Math.max(0, offset - 20);
        const currentRows=read().ledger().rows;
        for (let i = offset - 1; i >= start; i--) {
         const event = events[i];
         if (!hasOwn(currentRows, event.source)) continue;
         const node = el('div', items);
         node.className = 'cap-rel-node';
         if (!event.current) node.dataset.flashback = 'true';
         const head = el('div', node);
         head.className = 'cap-rel-head';
         const fl = el('span', head, `#${event.floor}`);
         fl.className = 'cap-rel-floor';
         const frameTag = el('span', head, event.current ? '当时状态' : (event.frame || '回忆'));
         frameTag.className = 'cap-rel-frame';
         if (event.when) {
          const wh = el('span', head, event.when);
          wh.className = 'cap-rel-when';
         }
         const changes = el('div', node);
         changes.className = 'cap-rel-changes';
         for (const [k, v] of Object.entries(event.changes)) {
          const kv = el('div', changes);
          kv.className = 'cap-rel-kv';
          const keyEl = el('span', kv, k);
          keyEl.className = 'cap-rel-key';
          const valEl = el('span', kv, String(v));
          valEl.className = 'cap-rel-val';
         }
        }
        offset = start; more.hidden = !offset;
       };
       more.onclick = page; page();
      });
     }
     const related = !stale && links.get(row.id);
     if (related?.length) {
      const details = el('details', card);
      details.className = 'cap-dossier-subbox cap-linked-box';
      el('summary', details, `关联档案 · ${related.length} 项`);
      details.addEventListener('toggle', () => {
       if (!details.open || details.dataset.loaded || identity() !== id || !active()) return;
       details.dataset.loaded = 'true';
       const items = el('div', details);
       items.className = 'cap-linked-list';
       let offset = 0;
       const more = el('button', details, '加载更多关联');
       more.type = 'button';
       more.className = 'cap-dossier-submore';
       function appendPage() {
        if (identity() !== id || !active()) return;
        for (const linked of related.slice(offset, offset + 20)) {
         const item = el('div', items);
         item.className = 'cap-linked-card';
         const topRow = el('div', item);
         topRow.className = 'cap-linked-head';
         const badge = el('span', topRow, linked.kind);
         badge.className = 'cap-dossier-kind';
         const nameEl = el('strong', topRow, linked.title);
         nameEl.className = 'cap-linked-title';
         appendMemoryProvenance(D, item, () => identity() === id && active() && read().provenance(linked.kind === '伏笔' ? 'foreshadow' : 'dossier', linked.id, {origin:'derived'}), jumpSource);
        }
        offset += 20;
        more.hidden = offset >= related.length;
       }
       more.onclick = appendPage;
       appendPage();
      });
     }
     const causal=!stale&&plotLinks.get(row.id);
     if(causal?.length){
      const details=el('details',card);details.className='cap-dossier-subbox cap-linked-box';
      el('summary',details,'剧情因果与事件关联 · '+causal.length+' 项');
      details.addEventListener('toggle',()=>{
       if(!details.open||details.dataset.loaded||identity()!==id||!active())return;
       details.dataset.loaded='true';
       const items=el('div',details);items.className='cap-linked-list';
       const more=el('button',details,'加载更多关联');more.type='button';
       let offset=0;
       function page(){
        if(identity()!==id||!active())return;
        const live=read(), projection=live.ledger();
        const current=indexPlotLinks(projection.entities.filter(r=>!manualIds.has(r.id)),
          r=>(r.sources||[]).length>0&&r.sources.every(k=>hasOwn(projection.rows,k)),k=>hasOwn(projection.rows,k)).get(row.id)||[];
        for(const edge of causal.slice(offset,offset+20)){
         if(!current.some(e=>e.row.id===edge.row.id&&e.label===edge.label&&e.ownerId===edge.ownerId&&e.source===edge.source))continue;
         const item=el('div',items);item.className='cap-linked-card';
         el('strong',item,edge.label+'｜'+edge.row.title);
         appendMemoryProvenance(D,item,()=>identity()===id&&active()&&read().provenance(
           edge.ownerKind==='伏笔'?'foreshadow':'dossier',edge.ownerId,{origin:'derived',sourceKey:edge.source}),jumpSource,'关联来源');
        }
        offset+=20;more.hidden=offset>=causal.length;
       }
       more.onclick=page;page();
      });
     }
     const actions = el('div', card);
     actions.className = 'cap-dossier-actions';
     const pin = el('button', actions);
     pin.type = 'button';
     pin.className = 'cap-dossier-pin';
     const syncPin = isPinned => {
      card.dataset.pinned = isPinned ? 'true' : 'false';
      pin.setAttribute('aria-pressed', String(isPinned));
      pin.innerHTML = `${icon('star', 13, { weight: isPinned ? 'fill' : 'regular' })}<span>${isPinned ? '核心记忆' : '设为核心'}</span>`;
     };
     syncPin(pinned);
     pin.onclick = async () => {
      await serial(async () => {
       check(id);
       const next = new Set(archive().weavePins || []);
       if (next.has(row.id)) next.delete(row.id);
       else next.add(row.id);
       archivePatch({ weavePins: [...next] });
      });
      syncPin((archive().weavePins || []).includes(row.id));
     };
     for (const [label, type, glyph] of [['编辑', 'edit', 'edit'], ['删除', 'delete', 'remove']]) {
      const button = el('button', actions);
      button.type = 'button';
      button.innerHTML = `${icon(glyph, 13)}<span>${label}</span>`;
      if (type === 'delete') button.className = 'shiyi-item-delete';
      button.onclick = () => {
       action = { type, row };
       if (finishView) finishView('close');
      };
     }
    }
    if (setCount) setCount(matched);
    if (matched > limit) {
     const more = el('button', list, `加载更多（${Math.min(limit, matched)}/${matched}）`);
     more.className = 'cap-dossier-more';
     more.type = 'button';
     more.onclick = () => { limit += 40; render(false); };
    }
    if (!list.children.length) el('p', list, '暂无匹配的留痕档案');
   }

   search.oninput = render;
   filter.onchange = () => {
    if (filters) filters.dossier = filter.value;
    render();
   };
   if (bindSearch) bindSearch(text => { search.value = text; render(); });
   else render();
   const result = await present('拾忆 · 留痕档案', box, [
    { label: '关闭', value: 'close' }, { label: '新建档案', value: 'new', kind: 'primary' }, { label: '从记忆整理', value: 'seed' },
   ], finish => { finishView = finish; });
   if (identity() !== id || !active()) return;
   if (action?.type === 'edit') await edit(id, action.row);
   else if (action?.type === 'delete') {
    const content = el('div', null, `删除档案「${action.row.title}」？不会删除原记忆。`);
    if (await modal('确认删除', content, [{ label: '取消', value: 'cancel' }, { label: '删除', value: 'yes' }]) === 'yes') {
     await serial(async () => {
      check(id);
      archivePatch({
       dossier: manual().filter(row => row.id !== action.row.id),
       traceHidden: { ...archive().traceHidden, [action.row.id]: true },
      });
     });
    }
   } else if (result === 'new') await edit(id);
   else if (result === 'seed') {
    const content = el('div');
    const select = el('select', content);
    select.setAttribute('aria-label', '来源记忆');
    select.setAttribute('data-cap-select', 'search');
    for (const [key, row] of live()) el('option', select, `${row.sourceMessage}楼 · ${row.title}`).value = key;
    if (!select.options.length) {
     notice('暂无有效记忆');
     continue;
    }
    if (await modal('选择来源记忆', content, [{ label: '取消', value: 'cancel' }, { label: '整理', value: 'yes' }]) === 'yes') {
     check(id);
     const row = new Map(live()).get(select.value);
     if (row) await edit(id, { sources: [select.value] }, row.content);
    }
   } else return;
  }
 }
 return {open};
}
