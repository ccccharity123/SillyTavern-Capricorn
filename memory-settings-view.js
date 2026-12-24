// Presentation-only state for the everyday memory overview. No storage or requests.
export function memoryOverview(config, progress, health, route) {
  const mode = ({legacy:'简约记忆',local:'本地长记忆',enhanced:'向量增强记忆',auto:'智能自动',unified:'长记忆'})[config.summaryMode] || '智能自动';
  if(!config.vectorEnabled || config.summaryMode==='legacy' || config.summaryMode==='local')
    return {mode, title:'本地记忆', detail:'自动整理剧情，不调用外部向量服务。', showProgress:false, action:null};
  if(!config.vectorUrl || !config.vectorModel)
    return {mode, title:'向量尚未配置',detail:'配置服务后可补全，已有剧情仍保留。',showProgress:false,action:null};
  const total=Math.max(0,Number(progress.total)||0),done=Math.max(0,Math.min(total,Number(progress.done)||0));
  if(progress.quotaPaused)
    return {mode,title:'本机存储空间不足',detail:'已暂停补全，旧记忆仍保留。释放空间后可继续。',showProgress:total>0,total,done,action:'resume'};
  if(/限流/.test(health))
    return {mode,title:'向量服务暂时限流',detail:'空闲时自动重试，仍可本地检索。',showProgress:total>0,total,done,action:null};
  if(/认证失败|额度不足|配置错误/.test(health))
    return {mode,title:'向量暂时不可用',detail:health+'；仍可本地检索。请在向量设置或诊断中处理。',showProgress:total>0,total,done,action:config.vectorMigration?'resume':null};
  if(/请求失败/.test(health)||progress.status.includes('构建失败'))
    return {mode,title:'补全等待恢复',detail:'暂时无法完成远程请求，仍可本地检索，稍后自动重试。',showProgress:total>0,total,done,action:null};
  if(!config.vectorMigration)
    return {mode,title:'向量检索已开启',detail:'按需检索，历史补全未开启。',showProgress:false,action:null};
  if(config.summaryMode==='auto'&&route&&route!=='enhanced')
    return {mode,title:'智能自动 · 本地运行',detail:'达到增强记忆条件后自动补全。',showProgress:false,action:null};
  if(progress.paused)
    return {mode,title:'历史补全已暂停',detail:progress.quotaPaused?'浏览器存储不足':'需要时可继续，不会删除旧索引。',showProgress:total>0,total,done,action:'resume'};
  if(progress.status==='本轮完成')
    return {mode,title:'历史记忆已补全',detail:total?done+' / '+total+' 条有效文本；新增内容将增量处理。':'当前没有需要补全的有效文本。',showProgress:total>0,total,done,action:null};
  return {mode,title:progress.busy?'正在整理历史记忆':'等待自动补全',detail:total?done+' / '+total+' 条有效文本；空闲时继续。':'等待收集有效摘要，空闲时自动处理。',showProgress:total>0,total,done,action:'pause'};
}
