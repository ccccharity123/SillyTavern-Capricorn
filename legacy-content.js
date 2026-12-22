// Compatibility only: remove legacy interactive blocks from old chat text.
// This file does not create, parse, display, or run interactive theater modules.
const START = '<cap-theater>';
const END = '</cap-theater>';
const LIMIT = 24000;

function blockEnd(value, start) {
  const body = start + START.length;
  let string = false, escape = false, fallback = -1;
  for (let i = body; i < value.length && i <= body + LIMIT; i++) {
    const ch = value[i];
    if (ch === '<' && value.startsWith(END, i)) {
      if (!string) return i + END.length;
      if (fallback < 0) fallback = i;
    }
    if (string && escape) escape = false;
    else if (string && ch === '\\') escape = true;
    else if (ch === '"') string = !string;
  }
  return fallback >= 0 ? fallback + END.length : value.length;
}

// V7 textual theater/chapters are presentation, never authoritative per-floor evidence.
export function stripTheater(value) {
  const text = String(value ?? '').replace(/<(万象剧场|摩羯番外|摩羯章节)(?=[\s>])[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'');
  let from = 0, result = '';
  for (let start = text.indexOf(START); start >= 0; start = text.indexOf(START, from)) {
    result += text.slice(from, start);
    from = blockEnd(text, start);
  }
  return result + text.slice(from);
}

// Extract the latest complete authoritative summary without changing original bytes.
export function extractSummary(value,{start='<summary>',end='</summary>'}={}){
  const text=stripTheater(value);
  let best=null,pos=-1;
  for(const [a,b] of [[start,end],['<summary>','</summary>'],['<摩羯纪要>','</摩羯纪要>']]){
    if(!a||!b)continue;
    const i=text.lastIndexOf(a),j=text.indexOf(b,i+a.length);
    if(i>=0&&j>=0&&i>pos){pos=i;best=text.slice(i+a.length,j).trim();}
  }
  return best;
}
export function summaryTitle(value){
  const text=String(value??'');
  const structured=text.match(/^\s*(?:<摩羯纪要>\s*)?<时间>[^<>]*<\/时间>\s*<标题>\s*([^<>\r\n]+)<\/标题>/u);
  return (structured?.[1]??text.match(/^\s*标题[：:]\s*([^\n]+)/m)?.[1])?.trim().slice(0,40)||null;
}
export function legacySummaryTime(value){
  return String(value??'').match(/^\s*(?:<摩羯纪要>\s*)?<时间>\s*([^<>\r\n]+)\s*<\/时间>/u)?.[1]?.trim()||null;
}
