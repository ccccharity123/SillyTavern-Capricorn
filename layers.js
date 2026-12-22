// A single bounded chapter grouping rule for normal and sharded retrieval.
// Authoritative summaries are never modified or removed by aggregation.
export const chapterSize=12;
export function chapterGroups(rows,meta={},keep=12,orderedKeys){
  const keys=orderedKeys||Object.keys(rows).sort((a,b)=>rows[a].sourceMessage-rows[b].sourceMessage);
  const end=Math.max(0,keys.length-Math.max(0,keep));
  const groups=[];
  let current;
  for(let i=0;i<end;i++){
    const key=keys[i],name=String(meta[key]?.chapter||'');
    if(!current||current.name!==name||current.keys.length>=chapterSize){
      current={name,keys:[]};groups.push(current);
    }
    current.keys.push(key);
  }
  return groups.map(({name,keys})=>{
    const first=rows[keys[0]].sourceMessage,last=rows[keys[keys.length-1]].sourceMessage;
    return {name,keys,title:name||'阶段 '+first+'–'+last,first,last};
  });
}
// A chapter is a lightweight navigation projection. Each full summary remains
// independently searchable, including content not sampled by this projection.
const sample=(value,limit)=>{
  const text=String(value??'');
  if(text.length<=limit)return text;
  const head=Math.floor(limit/3),mid=Math.floor((text.length-head)/2);
  return text.slice(0,head)+' … '+text.slice(mid,mid+head)+' … '+text.slice(-head);
};
export function chapterDocument(group,rows){
  const {keys,title,first,last}=group;
  const items=keys.map(key=>rows[key]);
  const key=JSON.stringify(keys);
  return {
    id:'c:'+key,key,kind:'chapter',sources:keys,chapterTitle:title,first,last,
    search:[sample(title,512),...items.map(row=>sample(row.title,192)+' '+sample(row.content,1536))].join('\n'),
    line:'章节｜'+title+'（'+first+'–'+last+'楼）：'+items.map(row=>'楼层 '+row.sourceMessage+'｜'+row.title+'：'+Array.from(String(row.content||'').slice(0,200)).slice(0,100).join('')).join('；'),
  };
}
export function chapters(rows,meta={},keep=12){
  return chapterGroups(rows,meta,keep).filter(group=>group.keys.length>1).map(group=>chapterDocument(group,rows));
}
