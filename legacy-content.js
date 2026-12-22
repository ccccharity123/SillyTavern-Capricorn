// Local, read-only extraction. Presentation and examples never become canon.
const excluded = new Set(['cap-theater','万象剧场','摩羯番外','摩羯章节','thinking','think',
  'analysis','reasoning','额外思考','image_think','director','forum','状态栏','题材',
  'chat','me','ta','dm','moment','group','mail','post','article','topic']);
const summaries = new Set(['summary','摩羯纪要']);
const ledgers = new Set(['table','摩羯留痕']);
const authority = new Set([...summaries,...ledgers,'bgm']);
const tokenPattern = /<(\/?)([\p{L}\p{N}_-]+)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>|`+|~{3,}/gu;
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function escaped(text, start) {
  let n=0;
  while(start>0&&text[--start]==='\\')n++;
  return n%2===1;
}
function codeEnd(text,start,marker){
  const from=start+marker.length;
  const line=text.slice(text.lastIndexOf('\n',start-1)+1,start);
  if(marker.length>=3&&/^[ \t]{0,3}$/.test(line)){
    const re=new RegExp('^ {0,3}'+marker[0]+'{'+marker.length+',}[ \\t]*\\r?$','gm');
    const lineEnd=text.indexOf('\n',from);
    if(lineEnd<0)return text.length;
    re.lastIndex=lineEnd+1;
    return re.exec(text)?re.lastIndex:text.length;
  }
  if(marker[0]==='~')return from;
  const re=/`+/g;re.lastIndex=from;
  let m;while((m=re.exec(text)))if(m[0].length===marker.length)return re.lastIndex;
  return from;
}
function jsonEnd(text,from,kind){
  const close=new RegExp('</'+escapeRegex(kind)+'\\s*>','iy');
  let quoted=false,escape=false;
  for(let i=from;i<text.length;i++){
    const ch=text[i];
    if(!quoted&&ch==='<'){
      close.lastIndex=i;const m=close.exec(text);if(m)return {start:i,end:close.lastIndex};
    }
    if(quoted&&escape)escape=false;
    else if(quoted&&ch==='\\')escape=true;
    else if(ch==='"')quoted=!quoted;
  }
  return null;
}
function blockEnd(text,from,kind){
  const re=new RegExp(tokenPattern);re.lastIndex=from;
  const stack=[kind];let nested=false,m;
  while((m=re.exec(text))){
    if(escaped(text,m.index))continue;
    if(!m[2]){re.lastIndex=codeEnd(text,m.index,m[0]);continue;}
    const name=m[2].toLowerCase();
    if(m[1]){
      if(name!==stack[stack.length-1])continue;
      stack.pop();
      if(!stack.length)return {start:m.index,end:re.lastIndex,nested};
    }else if(!m[0].endsWith('/>')&&(name===kind||excluded.has(name)||authority.has(name))){
      nested=true;
      if(ledgers.has(name)||name==='cap-theater'){
        const end=jsonEnd(text,re.lastIndex,name);
        if(!end)return null;
        re.lastIndex=end.end;
      }else stack.push(name);
    }
  }
  return null;
}
// Only recognized top-level blocks are eligible; a truncated region shields its tail.
// JSON strings may contain literal closing tags. Never parse tags inside payloads.
export function storyBlocks(value,extraTags=[]){
  const text=String(value??'');
  const custom=new Set(extraTags.map(x=>x.toLowerCase()));
  const scan=new RegExp(tokenPattern);
  const blocks=[];let m;
  while((m=scan.exec(text))){
    const start=m.index,from=scan.lastIndex;
    if(escaped(text,start))continue;
    if(!m[2]){
      const end=codeEnd(text,start,m[0]);
      if(end>from)blocks.push({kind:'code',start,end,excluded:true,complete:true});
      scan.lastIndex=end;continue;
    }
    const kind=m[2].toLowerCase();
    const skip=excluded.has(kind);
    if(m[1]||m[0].endsWith('/>')||(!skip&&!authority.has(kind)&&!custom.has(kind)))continue;
    const close=ledgers.has(kind)||kind==='cap-theater'?jsonEnd(text,from,kind):blockEnd(text,from,kind);
    const end=close?.end??text.length;
    blocks.push({kind,start,end,excluded:skip,complete:!!close&&!close.nested,
      payload:close?text.slice(from,close.start).trim():null});
    scan.lastIndex=end;
  }
  return blocks;
}
function without(value,blocks){
  let from=0,result='';
  for(const block of blocks){
    result+=value.slice(from,block.start);
    from=block.end;
  }
  return result+value.slice(from);
}
export function stripTheater(value){
  const text=String(value??'');
  return without(text,storyBlocks(text).filter(b=>b.excluded));
}
export function visibleStory(value){
  const text=String(value??'');
  return without(text,storyBlocks(text));
}
export function authoritativePayloads(value,kinds){
  const accepted=new Set(kinds);
  return storyBlocks(value).filter(b=>!b.excluded&&b.complete&&accepted.has(b.kind)).map(b=>b.payload);
}
export function extractSummary(value,{start='<summary>',end='</summary>'}={}){
  const text=String(value??'');
  const custom=typeof start==='string'&&start.match(/^<([\p{L}\p{N}_-]+)>$/u);
  const customTag=custom&&end==='</'+custom[1]+'>'?custom[1].toLowerCase():null;
  const kinds=new Set([...summaries,...(customTag?[customTag]:[])]);
  const blocks=storyBlocks(text,customTag?[customTag]:[]);
  let best=null,pos=-1;
  for(const b of blocks)if(!b.excluded&&b.complete&&kinds.has(b.kind)){best=b.payload;pos=b.start;}
  // Legacy arbitrary literal delimiters are still supported, only outside all detected regions.
  if(!customTag&&typeof start==='string'&&typeof end==='string'&&start&&end){
    let from=0;
    for(const b of [...blocks,{start:text.length,end:text.length}]){
      const segment=text.slice(from,b.start);
      let i=segment.lastIndexOf(start),j=i<0?-1:segment.indexOf(end,i+start.length);
      if(i>=0&&j>=0&&from+i>pos){pos=from+i;best=segment.slice(i+start.length,j).trim();}
      from=b.end;
    }
  }
  return best;
}
export function summaryTitle(value){
  const text=String(value??'');
  const structured=text.match(/^\s*(?:<摩羯纪要>\s*)?(?:<时间>[^<>]*<\/时间>\s*)?<标题>\s*([^<>\r\n]+)<\/标题>/u);
  return (structured?.[1]??text.match(/^\s*标题[：:]\s*([^\n]+)/m)?.[1])?.trim().slice(0,40)||null;
}
export function legacySummaryTime(value){
  return String(value??'').match(/^\s*(?:<摩羯纪要>\s*)?<时间>\s*([^<>\r\n]+)\s*<\/时间>/u)?.[1]?.trim()||null;
}
