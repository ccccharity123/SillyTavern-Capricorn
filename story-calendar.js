import {legacySummaryTime} from './legacy-content.js?v=4.8.11';
// Gregorian calendar parsing for explicit fictional dates only.
// Date.UTC is used for validation and weekday calculation, never today's date.
const digits='零一二三四五六七八九';
function chineseNumber(value){
  const s=value.replace(/〇/g,'零').replace(/两/g,'二');
  if(s.includes('十')){
    const [a,b]=s.split('十');return (a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0);
  }
  return Number([...s].map(c=>digits.indexOf(c)).join(''));
}
function normalized(value){
  return String(value??'').normalize('NFKC').trim()
    .replace(/([零〇一二两三四五六七八九十]+)([年月日号点时分])/gu,(_,v,u)=>chineseNumber(v)+u);
}
const datePattern=/^(?:(\d{4})\s*[年\/.\-])?\s*(\d{1,2})\s*[月\/.\-]\s*(\d{1,2})\s*(?:日|号)?(?!\d)/u;
const maxDay=(year,month)=>new Date(Date.UTC(year||2000,month,0)).getUTCDate();
const validYear=y=>Number.isInteger(y)&&y>=1000&&y<=9999;
function datePart(text,baseYear){
  const match=text.match(datePattern);
  if(!match)return null;
  const year=match[1]?Number(match[1]):validYear(baseYear)?baseYear:null;
  const month=Number(match[2]),day=Number(match[3]);
  if(match[1]&&!validYear(year)||month<1||month>12||day<1||day>maxDay(year,month))return null;
  return {year,month,day,explicitYear:!!match[1],rest:text.slice(match[0].length).trim()};
}
function clockPart(text){
  text=text.replace(/^星期[日一二三四五六天]\s*/u,'').replace(/^周[日一二三四五六天]\s*/u,'');
  const m=text.match(/^(凌晨|早上|上午|中午|下午|傍晚|晚上|夜间)?\s*(\d{1,2})\s*(?::\s*(\d{1,2})|[点时]\s*(?:(\d{1,2})\s*分?|半)?)/u);
  if(!m){const period=text.match(/^(凌晨|早上|上午|中午|下午|傍晚|晚上|夜间)/u)?.[0]||'';return {minute:null,period,rest:text.slice(period.length).trim()};}
  let hour=Number(m[2]),minute=Number(m[3]||m[4]||(m[0].includes('半')?30:0));
  if(hour>23||minute>59)return {minute:null,period:'',rest:text};
  if(['下午','傍晚','晚上','夜间'].includes(m[1])&&hour<12)hour+=12;
  if(m[1]==='中午'&&hour<11)hour+=12;
  if(m[1]==='凌晨'&&hour===12)hour=0;
  return {minute:hour*60+minute,period:'',rest:text.slice(m[0].length).trim()};
}
const pad=n=>String(n).padStart(2,'0');
function format(part){
  const {year,month,day,minute,period}=part;
  const weekday=year?' 星期'+'日一二三四五六'[new Date(Date.UTC(year,month-1,day)).getUTCDay()]:'';
  return (year?year+'年':'年份待确认｜')+pad(month)+'月'+pad(day)+'日'+weekday+' '+
    (minute===null?period||'时间待确认':pad(Math.floor(minute/60))+':'+pad(minute%60));
}
function readPart(text,baseYear){
  const date=datePart(text,baseYear);
  if(!date)return null;
  const clock=clockPart(date.rest);
  return {...date,...clock};
}
export function parseStoryDate(value,{baseYear=null,summary=false}={}){
  const original=String(value??'').trim();
  const legacy=summary?legacySummaryTime(original):null;
  if(!original)return null;
  // Prefer an explicitly labelled time field, even if it follows a title.
  const labelled=original.match(/(?:^|\n)\s*(?:剧情时间|当前时间|时间|日期)\s*[：:]\s*([^\n|｜]+)/u);
  let text=normalized(legacy??(labelled?labelled[1]:original.split('\n')[0])).replace(/^年份待确认[｜|]\s*/u,'');
  // A summary may start with a date, but never search arbitrary prose for one.
  const start=readPart(text,baseYear);
  if(!start)return null;
  const separator=start.rest.match(/^(?:至|到|—|–|~|～)\s*/u);
  let end=null,uncertainEnd='';
  if(separator){
    const tail=start.rest.slice(separator[0].length);
    // A cross-year endpoint without a year remains uncertain. Same-year
    // ranges can inherit a known start year only when calendar order agrees.
    const part=readPart(tail,start.year);
    if(part){
      if(!part.explicitYear&&(part.month<start.month||part.month===start.month&&part.day<start.day))part.year=null;
      end=part;
    }else{
      const clock=clockPart(tail);
      if(clock.minute!==null&&start.minute!==null&&clock.minute>=start.minute)
        end={...start,minute:clock.minute,period:'',rest:clock.rest};
      else if(clock.minute!==null)uncertainEnd=pad(Math.floor(clock.minute/60))+':'+pad(clock.minute%60)+'（结束日期待确认）';
      else uncertainEnd=tail;
    }
  }
  return {start,end,uncertainEnd,label:format(start)+(end?' — '+format(end):uncertainEnd?' — '+uncertainEnd:''),labelled:!!(labelled||legacy),summary};
}
export function storyTimeLabel(value,baseYear=null){
  const parsed=parseStoryDate(value,{baseYear,summary:true});
  if(parsed)return parsed.label;
  return legacySummaryTime(value)||String(value??'').match(/(?:^|\n)\s*(?:剧情时间|当前时间|时间|日期)\s*[：:]\s*([^\n|｜]+)/u)?.[1]?.trim()||null;
}
export function dateKey(part){
  return part?.year?part.year*10000+part.month*100+part.day:null;
}
export function timelineOrder(rows,byDate=false){
  if(!byDate)return rows.slice().sort((a,b)=>a.floor-b.floor);
  return rows.map(row=>({row,date:parseStoryDate(row.when)})).sort((a,b)=>{
    const x=dateKey(a.date?.start),y=dateKey(b.date?.start);
    if(x!==null&&y!==null)return x-y||(a.date.start.minute??1440)-(b.date.start.minute??1440)||a.row.floor-b.row.floor;
    if(x!==null||y!==null)return x!==null?-1:1;
    return a.row.floor-b.row.floor;
  }).map(item=>item.row);
}
export function latestStoryClock(rows){
  let latest=null;
  for(const [source,row] of Object.entries(rows||{})){
    const value=row?.value;
    if(!value||!Number.isSafeInteger(row.floor)||!['当前','现在',''].includes(String(value.叙事时态||'').trim()))continue;
    const parsed=parseStoryDate(value.时间);
    if(!parsed||parsed.end||parsed.uncertainEnd||parsed.start.rest||dateKey(parsed.start)===null)continue;
    if(!latest||row.floor>latest.floor)latest={source,floor:row.floor,date:parsed.start,label:parsed.label};
  }
  return latest;
}
export function deadlineHint(value,clock){
  if(!value||!clock)return '';
  const parsed=parseStoryDate(value);
  if(!parsed||parsed.end||parsed.uncertainEnd||parsed.start.rest||!parsed.start.explicitYear)return '';
  const due=dateKey(parsed.start),now=dateKey(clock.date);
  if(due===null||now===null)return '';
  if(now>due||now===due&&parsed.start.minute!==null&&clock.date.minute!==null&&clock.date.minute>parsed.start.minute)return '期限已过 · 待核对';
  return now===due?'到期日 · 待核对':'期限未到';
}
