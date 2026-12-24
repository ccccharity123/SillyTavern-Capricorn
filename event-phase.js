// Explicit phase labels only; never infer that an event happened from its
// name, a date, relation, planned outcome, or the real clock.
import {hasOwn} from './compat.js';
import {parseStoryDate,dateKey} from './story-calendar.js?v=4.8.10';
const labels={
  planned:['计划','计划中','拟定','拟发生','尚未发生','未发生','待发生','预定','筹备中'],
  ongoing:['进行中','正在发生','已开始'],
  occurred:['已发生','已结束','已完成','已实现'],
  cancelled:['已取消','取消','已废弃','已错过','已失效'],
  uncertain:['未知','未确认','待核实','待确认','不确定'],
};
const lookup=new Map(Object.entries(labels).flatMap(([phase,values])=>values.map(value=>[value,phase])));
const norm=value=>typeof value==='string'?value.trim().normalize('NFKC'):'';
export const phaseLabel={planned:'计划中（未确认发生）',ongoing:'进行中（未确认结束）',occurred:'已发生（明确记录）',cancelled:'已取消或失效',uncertain:'阶段待核实'};
export function explicitEventPhase(fields){
  if(!fields)return null;
  const status=lookup.get(norm(fields.状态));
  if(hasOwn(fields,'事件阶段')){
    const phase=lookup.get(norm(fields.事件阶段))||'uncertain';
    return status&&status!==phase?'uncertain':phase;
  }
  return status||null;
}
export function eventPhase(row){
  return row?.kind==='事件'?(row.eventPhaseConflict===true?'uncertain':hasOwn(phaseLabel,row.eventPhase)?row.eventPhase:explicitEventPhase(row.fields)):null;
}
export const eventMayBeCausal=row=>!eventPhase(row)||eventPhase(row)==='occurred';
export function explicitMoment(when){
  const date=parseStoryDate(when);
  if(!date||date.end||date.uncertainEnd||!date.start.explicitYear||date.start.minute===null||date.start.rest)return null;
  return dateKey(date.start)*1440+date.start.minute;
}
