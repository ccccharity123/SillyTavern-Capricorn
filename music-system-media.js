// The classic mobile path follows the original 2.7.5 implementation:
// one persistent, directly playing audio element and its own document's MediaSession.
// No artwork fetch/bitmap/data-URL conversion and no simulated playback state.
export const mobileMediaModes=Object.freeze([
  ['classic','A · 经典单元素'],
  ['playback','B · Playback 单元素'],
  ['legacy275','C · 2.7.5 历史模式'],
  ['legacy275-playback','D · 2.7.5 + Playback（实验）'],
]);
export function mediaProfile(mode,apple=false){
  const id=mobileMediaModes.some(([key])=>key===mode)?mode:(apple?'playback':'classic');
  return {id,legacy:id.startsWith('legacy275'),playback:id==='playback'||id==='legacy275-playback'};
}
export function applyLegacyLayout(document,graph,legacy){
  // Historic 2.7.5 mounted an empty second element (never plays on mobile).
  // Reproduce DOM topology only; do not add a second source or silent audio.
  if(legacy){
    graph.preload='metadata';graph.style.cssText='display:none';graph.removeAttribute('webkit-playsinline');graph.removeAttribute('aria-hidden');
    if(!graph.isConnected)document.body.append(graph);
  }else if(graph.isConnected)graph.remove();
}
export function createMediaElement(document,{classic=false,attach=true}={}){
  const audio=document.createElement('audio');
  audio.preload=classic?'metadata':'auto';
  audio.playsInline=true;
  audio.setAttribute('playsinline','');
  if(classic)audio.style.display='none';
  else{
    audio.setAttribute('webkit-playsinline','');
    audio.setAttribute('aria-hidden','true');
    audio.style.cssText='position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-10000px;top:0';
  }
  if(attach)document.body.append(audio);
  return audio;
}
export function createClassicMediaSession(audio){
  // MediaSession belongs to the browsing context that owns the real media.
  const view=audio.ownerDocument.defaultView;
  const session=view?.navigator?.mediaSession;
  const Metadata=view?.MediaMetadata;
  let key='',metadata=null,handlers={},actionsBound=false,diagnostic='尚未注册';
  let lastState='',actionCount=0;
  function position(){
    const duration=audio.duration;
    if(!metadata||session?.metadata!==metadata||!Number.isFinite(duration)||duration<=0)return;
    try{session?.setPositionState({duration,position:Math.max(0,Math.min(duration,audio.currentTime||0)),playbackRate:audio.playbackRate||1})}catch{}
  }
  function bind(){
    if(!session||actionsBound)return;
    actionCount=0;
    for(const [action,callback] of Object.entries(handlers)){
      try{session.setActionHandler(action,callback);actionCount++}catch{}
    }
    actionsBound=true;
  }
  function clear(){
    if(!metadata&&!actionsBound)return;
    // Another media player in this document may now own the session.
    if(session&&(!session.metadata||session.metadata===metadata)){
      for(const action of Object.keys(handlers))try{session.setActionHandler(action,null)}catch{}
      try{session.metadata=null}catch{}
      try{session.playbackState='none'}catch{}
      try{session.setPositionState()}catch{}
    }
    key='';metadata=null;lastState='';actionsBound=false;actionCount=0;diagnostic='未持有媒体会话';
  }
  function sync(track,cover,{prepare=false,loading=false,rebind=false,legacy=false}={}){
    if(!session||!Metadata){diagnostic='同文档 MediaSession / MediaMetadata 不可用';return}
    if(!track||!audio.getAttribute('src')){
      // Candidate lookup can temporarily remove a source between consecutive tracks.
      if(!loading)clear();
      return;
    }
    const nextKey=JSON.stringify([track.title,track.artist,cover]);
    if(legacy&&(prepare||audio.paused&&loading))return;
    if(nextKey!==key||!legacy&&(!session.metadata||(prepare||rebind&&!audio.paused)&&session.metadata!==metadata)){
      try{
        const base={title:String(track.title||'声屿'),artist:String(track.artist||''),album:'声屿'};
        try{metadata=new Metadata({...base,artwork:cover?[{src:cover}]:[]});session.metadata=metadata;diagnostic=cover?'原始远程封面已提交':'无封面，标题已提交'}
        catch{metadata=new Metadata(base);session.metadata=metadata;diagnostic='封面不兼容，纯文本元数据已提交'}
        key=nextKey;
        lastState='';
        actionsBound=false;
      }catch(e){metadata=null;key='';diagnostic='元数据失败：'+e.name}
    }
    // Do not seize another media app's session on an idle lifecycle notification.
    if(!metadata||session.metadata!==metadata)return;
    if(!legacy&&(rebind||prepare))actionsBound=false;
    bind();
    // Register metadata and controls before play(), but don't report fake "playing"
    // or set "paused" while an actual start request is pending.
    if(prepare||loading&&audio.paused)return;
    const state=audio.paused?'paused':'playing';
    try{if(lastState!==state||session.playbackState!==state){session.playbackState=state;lastState=state}}catch{}
    position();
  }
  return {sync,clear,position,setHandlers(value){handlers=value;actionsBound=false},
    status:()=>({diagnostic,actions:actionCount,owned:!!metadata&&session?.metadata===metadata,state:session?.playbackState||'unknown'})};
}

// A paused source remains a legitimate system-media target in mobile playback mode.
export function releaseSessionOnPause({mobile,mode,hasSource}){
  return !mobile||!mediaProfile(mode).playback||!hasSource;
}
