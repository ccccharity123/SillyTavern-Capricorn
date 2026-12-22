// Keep author wording in the archive; classify it only for recall decisions.
const groups = {
  active: ['未解决','发展中','待解决','待兑现','未完成','进行中','未回收','待回收','尚未兑现','待推进'],
  resolved: ['已回收','已解决','已完成','已兑现','已揭晓'],
  closed: ['已废弃','已失效','已错过','已取消','已终止','已结束','已中止'],
  paused: ['搁置','已搁置','暂停','已暂停','暂缓'],
};
const lookup=new Map(Object.entries(groups).flatMap(([group,values])=>values.map(value=>[value,group])));
export function threadStatus(value){
  return lookup.get(String(value??'').normalize('NFKC').trim())||'unknown';
}
export const threadStatusOptions=['未解决','发展中','待兑现','暂停','已回收','已兑现','已错过','已失效','已废弃','进行中','待推进','已完成','已结束','未确认'];
