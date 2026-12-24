import {buildCastNetwork} from './cast-network.js?v=4.8.0-rc.20';
import {traceContributions,isRestricted,fuzzy} from './traces.js?v=4.8.10';
import {eventPhase,explicitEventPhase,phaseLabel} from './event-phase.js?v=4.8.0-rc.20';
import {timelineOrder} from './story-calendar.js?v=4.8.10';
import {appendMemoryProvenance} from './memory-provenance.js';

const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const txt=v=>v==null?'—':Array.isArray(v)?v.map(txt).join('、'):object(v)?Object.entries(v).map(([k,x])=>k+'：'+txt(x)).join('；'):String(v);
const safeString=v=>typeof v==='string'?v:'';
const fieldOrder=['姓名','名称','身份','人物','类型','状态','事件阶段','所在地','存活状态','持有者','所有者','归属','目标','期限','变化','内容','结果','原因','时间','叙事时态','别名'];
const reserved=new Set(['时间','叙事时态']);
export function rawTableRows(ledger){
  const out=[];
  for(const [key,row] of Object.entries(ledger.rows||{}).sort((a,b)=>b[1].floor-a[1].floor)){
    if(!object(row.value))continue;
    let count=0;
    for(const [kind,value] of Object.entries(row.value)){
      if(reserved.has(kind))continue;
      const items=Array.isArray(value)?value.length?value:[value]:[value];
      for(const item of items){
        const fields=object(item)?item: {内容:item};
        out.push({key,kind,floor:row.floor,title:safeString(fields.姓名)||safeString(fields.名称)||kind,fields,when:safeString(fields.时间)||safeString(row.value.时间),frame:safeString(fields.叙事时态)||safeString(row.value.叙事时态)||'当前',origin:'table'});
        count++;
      }
    }
    if(!count)out.push({key,kind:'无增量',floor:row.floor,title:'本楼无结构化变化',fields:{},when:safeString(row.value.时间),frame:safeString(row.value.叙事时态)||'当前',origin:'table'});
  }
  return out;
}
export function currentTableRows(ledger,entities){
  return (entities||[]).map(row=>{
    const keys=(row.sources||[]).filter(k=>ledger.rows[k]);const key=keys.at(-1);
    const fields=row.fields||{内容:row.body||'',人物:row.people||'',状态:row.status||''};
    const phase=eventPhase(row);
    return {key:row.id,kind:row.kind,title:row.title,fields:phase?{...fields,事件阶段:phaseLabel[phase]}:fields,
      when:safeString(fields.时间)||(key&&safeString(ledger.rows[key].value?.时间)?'记录：'+ledger.rows[key].value.时间:''),floor:key?ledger.rows[key].floor:null,origin:'dossier',manual:!row.auto};
  }).sort((a,b)=>(b.floor??-1)-(a.floor??-1)||a.title.localeCompare(b.title,'zh'));
}
export function visibleColumns(rows,category){
  if(!category)return ['人物','类型','状态','事件阶段','详情'];
  const seen=new Set(rows.flatMap(r=>Object.keys(r.fields)).filter(k=>!['姓名','名称','时间','叙事时态'].includes(k)));
  const all=[...fieldOrder.filter(k=>seen.delete(k)),...seen];
  return [...all.slice(0,8),...(all.length>8?['详情']:[])];
}
// A relationship is a hyperedge, not a clique. Do not infer bonds from co-occurrence,
// aliases, unresolved participants, events, private or manually ambiguous records.
export function relationshipGraph(ledger,entities){
  const graph=buildCastNetwork(entities,ledger.rows);
  const edges=[...graph.links.values()].filter(e=>e.row.kind==='关系'&&e.ids.length>=1);
  return {...graph,edges};
}
export function relationshipFocus(graph,personId){
  return (graph.byPerson.get(personId)||[]).filter(e=>e.row.kind==='关系').slice().sort((a,b)=>b.floor-a.floor||a.id.localeCompare(b.id));
}
export function eventEntries(ledger,{hidden={},byDate=true,phase='',query=''}={}){
  const events=[],restricted=new Set(),current=new Set(),eventRows=new Map((ledger.entities||[]).filter(r=>r.kind==='事件').map(r=>[r.id,r]));
  // Restriction or tombstones must not be bypassed by a history visualization.
  const contributions=[];
  for(const [key,row] of Object.entries(ledger.rows||{}).sort((a,b)=>a[1].floor-b[1].floor)){
    for(const c of traceContributions(key,row)){
      if(c.kind!=='事件')continue;
      if(c.current){current.add(c.id);if(isRestricted(c.row))restricted.add(c.id);else if(c.row.公开===true)restricted.delete(c.id);}
      contributions.push(c);
    }
  }
  for(const c of contributions){
    if(hidden[c.id]||restricted.has(c.id)||isRestricted(c.row)||current.has(c.id)&&!eventRows.has(c.id))continue;
    const fields=c.row,conflict=eventRows.get(c.id)?.eventPhaseConflict===true,stage=conflict?'uncertain':explicitEventPhase(fields)||'legacy';
    if(phase&&stage!==phase)continue;
    if(!fuzzy([c.title,txt(fields),c.when,c.frame].join(' '),query))continue;
    events.push({id:c.id+':'+c.key+':'+c.index,key:c.key,floor:c.floor,title:c.title,when:c.when,frame:c.frame,stage,conflict,fields});
  }
  return timelineOrder(events,byDate);
}
const phaseText={...phaseLabel,legacy:'旧记录 · 阶段未标明'};
const ns='http://www.w3.org/2000/svg';
const shorten=(s,n)=>[...String(s??'')].length>n?[...String(s)].slice(0,n-1).join('')+'…':String(s??'');
function graphDiagram(D,parent,graph,focus,edges,onFocus){
  const scroll=D.createElement('div');scroll.className='cap-visual-scroll cap-relationship-scroll';scroll.setAttribute('aria-label','人物关系图，可横向滚动');scroll.tabIndex=0;parent.append(scroll);
  const svg=D.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 620 '+Math.max(120,edges.reduce((n,e)=>n+Math.max(78,(Math.min(10,e.ids.filter(x=>x!==focus).length)+(e.ids.length>11?1:0)+(e.unresolved.length?1:0))*39+18),0)+20));svg.setAttribute('role','group');svg.setAttribute('aria-label','已明确记录的人物关系图');scroll.append(svg);
  const add=(tag,attrs,text,parent=svg)=>{const el=D.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));if(text!=null)el.textContent=text;parent.append(el);return el};
  const line=(x1,y1,x2,y2)=>add('path',{d:'M '+x1+' '+y1+' C '+((x1+x2)/2)+' '+y1+' '+((x1+x2)/2)+' '+y2+' '+x2+' '+y2,class:'cap-graph-edge'});
  const node=(x,y,w,h,label,sub,cls,id)=>{
    const g=add('g',{class:'cap-graph-node '+cls,...(id?{role:'button',tabindex:0,'aria-label':'查看 '+label+' 的关系'}:{})});
    add('rect',{x,y,width:w,height:h,rx:9},null,g);add('title',{},label+(sub?' · '+sub:''),g);
    add('text',{x:x+w/2,y:y+(sub?19:h/2+5),'text-anchor':'middle'},shorten(label,10),g);
    if(sub)add('text',{x:x+w/2,y:y+36,'text-anchor':'middle',class:'cap-graph-sub'},shorten(sub,19),g);
    if(id){g.addEventListener('click',()=>onFocus(id));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onFocus(id)}});}
  };
  const layouts=[];let y=10;
  for(const edge of edges){
    const other=edge.ids.filter(x=>x!==focus);
    const people=[...other.slice(0,10).map(id=>({id,label:graph.persons.get(id)?.title||'未识别'})),...(other.length>10?[{label:'另有 '+(other.length-10)+' 人'}]:[]),...(edge.unresolved.length?[{label:'未核实 · '+edge.unresolved.length+' 人'}]:[])];
    const height=Math.max(78,people.length*39+18);layouts.push({edge,people,y,height,mid:y+height/2});y+=height;
  }
  const middle=y/2+5;
  for(const {edge,people,y:top,height,mid} of layouts){
    line(142,middle,232,mid);
    people.forEach((p,i)=>line(402,mid,470,top+18+i*39+15));
  }
  node(10,middle-27,132,54,graph.persons.get(focus)?.title||'人物','当前焦点','focus');
  for(const {edge,people,y:top,mid} of layouts){
    node(232,mid-24,170,48,edge.row.title,[edge.row.fields?.类型,edge.row.status].filter(Boolean).join(' · ')||'明确关系','relation');
    people.forEach((p,i)=>node(470,top+18+i*39,140,30,p.label,'',p.id?'person':'unresolved',p.id));
  }
}
// All DOM output uses textContent; no third-party chart code, external requests or persisted projection.
export function mountMemoryVisuals({D,ledger,entities,hidden,bindSearch,setCount,filters,valid,provenance,jump}){
  const make=(tag,parent,text,cls)=>{const n=D.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;parent?.append(n);return n;};
  const box=make('section',null,null,'cap-memory-visual');
  const menu=make('div',box,null,'cap-visual-tabs');menu.setAttribute('aria-label','档案展示方式');
  const tools=make('div',box,null,'shiyi-view-controls cap-visual-controls');
  const q=make('input',bindSearch?null:tools);q.type='search';q.placeholder='搜索人物、事件或字段';
  const category=make('select',tools);category.setAttribute('aria-label','表格分类');
  const people=make('select',tools);people.setAttribute('aria-label','关系图焦点人物');
  const stage=make('select',tools);stage.setAttribute('aria-label','事件阶段');
  const dateOrder=make('select',tools);dateOrder.setAttribute('aria-label','排序方式');
  const hint=make('p',box,null,'cap-visual-hint');
  const body=make('div',box,null,'cap-visual-body');
  const nav=make('div',box,null,'shiyi-view-pagination');
  const button=(parent,label,fn)=>{const b=make('button',parent,label);b.type='button';b.onclick=fn;return b};
  const prev=button(nav,'上一页',()=>{page--;draw()});const info=make('span',nav);const next=button(nav,'下一页',()=>{page++;draw()});
  const modes=[['current','总表'],['floor','逐楼记录'],['graph','关系图'],['events','事件轴']];
  let mode=modes.some(([id])=>id===filters?.tableVisualMode)?filters.tableVisualMode:'current',page=0,focus=filters?.tableVisualFocus||'',term='',timer,closed=false;
  const graph=relationshipGraph(ledger,entities),tables={};
  const getTable=()=>tables[mode]??=mode==='current'?currentTableRows(ledger,entities):rawTableRows(ledger);
  const opts=(select,items,selected)=>{select.replaceChildren();for(const [v,label] of items){const option=make('option',select,label);option.value=v;}if(items.some(([v])=>v===selected))select.value=selected;};
  opts(stage,[['','全部阶段'],...Object.entries(phaseText)],'');
  opts(dateOrder,[['date','剧情日期'],['floor','楼层顺序']],'date');
  const modeButtons=new Map(modes.map(([id,label])=>[id,button(menu,label,()=>{mode=id;page=0;if(filters)filters.tableVisualMode=id;setup();draw()})]));
  function setup(){
    for(const [id,b] of modeButtons)b.setAttribute('aria-pressed',String(id===mode));
    const tabular=mode==='current'||mode==='floor';
    category.hidden=!tabular;people.hidden=mode!=='graph';stage.hidden=dateOrder.hidden=mode!=='events';
    if(tabular){const categories=[...new Set(getTable().map(r=>r.kind))];opts(category,[['','全部分类'],...categories.map(x=>[x,x])],filters?.table||'');}
    if(mode==='graph'){
      const all=[...graph.persons.values()].sort((a,b)=>a.title.localeCompare(b.title,'zh'));
      const filtered=all.filter(row=>!term||fuzzy([row.title,txt(row.fields),...relationshipFocus(graph,row.id).map(e=>e.row.title)].join(' '),term));
      opts(people,filtered.map(p=>[p.id,p.title]),focus);focus=people.value;
    }
  }
  function pageSlice(rows,size){
    const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.max(0,Math.min(page,pages-1));info.textContent=(page+1)+' / '+pages+' · '+rows.length+' 条';prev.disabled=page===0;next.disabled=page>=pages-1;nav.hidden=pages<=1;setCount?.(rows.length);
    return rows.slice(page*size,(page+1)*size);
  }
  function source(parent,kind,id,label,origin){
    appendMemoryProvenance(D,parent,()=>valid()&&provenance(kind,id,origin?{origin}:{}),jump,label);
  }
  function empty(label){make('p',body,label,'cap-visual-empty')}
  function tableView(){
    const rows=getTable().filter(r=>(!category.value||r.kind===category.value)&&(!term||fuzzy([r.kind,r.title,txt(r.fields),r.when,r.floor].join(' '),term)));
    hint.textContent=mode==='current'?'当前有效档案 · 公共随层事实及手动档案；完整历史请查看逐楼记录。':'原始随层增量 · 每项独立一行，含历史与认知数据；不等于当前公共事实。';
    const pageRows=pageSlice(rows,25);if(!rows.length)return empty('暂无匹配的表格记录');
    const cols=visibleColumns(rows,category.value);
    const scroll=make('div',body,null,'cap-visual-scroll');scroll.tabIndex=0;scroll.setAttribute('aria-label','表格，可横向滚动');
    const table=make('table',scroll,null,'cap-data-grid');const head=make('thead',table),tr=make('tr',head);
    for(const name of ['名称','类别',...cols,'剧情时间','楼层／来源']){const th=make('th',tr,name);th.scope='col';}
    const tbody=make('tbody',table);
    for(const r of pageRows){
      const row=make('tr',tbody),title=make('th',row,r.title);title.scope='row';
      make('td',row,r.kind+(r.manual?' · 手动':''));
      for(const col of cols){const cell=make('td',row);
        if(col==='详情'){const detail=make('details',cell);make('summary',detail,'查看字段');const dl=make('dl',detail);for(const [k,v] of Object.entries(r.fields)){make('dt',dl,k);make('dd',dl,txt(v));}}
        else make('span',cell,txt(r.fields[col]));
      }
      make('td',row,(r.when||'未记载')+(r.frame&&r.frame!=='当前'?' · '+r.frame:''));
      const cell=make('td',row);source(cell,r.origin,r.key,Number.isInteger(r.floor)?'#'+r.floor:'来源',r.manual?'manual':r.origin==='dossier'?'derived':undefined);
    }
  }
  function graphView(){
    hint.textContent='只绘制有公开有效来源、姓名唯一匹配的明确关系。多人关系经同一关系节点连接，不推定两两关系或知情。';
    const all=relationshipFocus(graph,focus);
    const rows=pageSlice(all,6);
    if(!focus)return empty('暂无匹配人物。请先从正史提取人物档案。');
    if(!rows.length)return empty('该人物暂无明确关系记录，已知人物仍可在总表查看。');
    graphDiagram(D,body,graph,focus,rows,id=>{focus=id;if(filters)filters.tableVisualFocus=id;const known=graph.persons.get(id);if(known&&!Array.from(people.options).some(o=>o.value===id)){const opt=make('option',people,known.title);opt.value=id;}people.value=id;page=0;draw()});
    const list=make('div',body,null,'cap-graph-legend');
    for(const e of rows){
      const item=make('article',list,null,'cap-visual-record');make('strong',item,e.row.title);
      make('p',item,[e.row.fields?.类型,e.row.status,e.ids.map(id=>graph.persons.get(id)?.title).filter(Boolean).join('、'),e.unresolved.length?'未核实 '+e.unresolved.length+' 人':''].filter(Boolean).join(' · '));
      if(e.row.fields?.变化)make('p',item,e.row.fields.变化);
      source(item,'table',e.source,'第 '+e.floor+' 楼');
    }
  }
  function timeline(){
    const rows=eventEntries(ledger,{hidden,byDate:dateOrder.value==='date',phase:stage.value,query:term});
    hint.textContent=dateOrder.value==='date'?'明确日期按剧情时间排序，未能核实完整日期的记录随后按楼层展示。计划、回忆和未确认事件明确区分。':'按叙述楼层排序；同一事件的多次变化保留，不代表重复发生。';
    const shown=pageSlice(rows,20);if(!rows.length)return empty('暂无符合条件的关键事件');
    const list=make('ol',body,null,'cap-event-axis');
    for(const e of shown){
      const item=make('li',list,null,'cap-event-node');item.dataset.phase=e.stage;
      const top=make('div',item,null,'cap-event-top');make('span',top,e.when||'剧情日期未记载');make('span',top,'#'+e.floor);
      make('strong',item,e.title);
      const badges=make('div',item,null,'cap-event-badges');make('span',badges,phaseText[e.stage]);if(e.frame&&e.frame!=='当前')make('span',badges,e.frame);if(e.conflict)make('span',badges,'阶段冲突待核对');
      const details=make('dl',item);
      for(const [k,v] of Object.entries(e.fields)){if(['姓名','名称','时间','叙事时态','事件阶段','公开'].includes(k))continue;make('dt',details,k);make('dd',details,txt(v));}
      source(item,'table',e.key,'查看来源');
    }
  }
  function draw(){if(closed||!valid())return;body.replaceChildren();if(mode==='graph')graphView();else if(mode==='events')timeline();else tableView()}
  function search(text){q.value=text;term=text.trim();page=0;if(mode==='graph')setup();draw()}
  q.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>search(q.value),120)};
  category.onchange=()=>{if(filters)filters.table=category.value;page=0;draw()};
  people.onchange=()=>{focus=people.value;if(filters)filters.tableVisualFocus=focus;page=0;draw()};
  stage.onchange=dateOrder.onchange=()=>{page=0;draw()};
  setup();if(bindSearch)bindSearch(search);else draw();
  return {element:box,destroy(){closed=true;clearTimeout(timer)}};
}
