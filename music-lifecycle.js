// A bounded, event-driven recovery policy for the *current* media element only.
// No background timer, keepalive audio, network reload or simulated playback.
export function createPlaybackRecovery({read, play, log=()=>{}, now=()=>Date.now(), grace=1800,foregroundRetries=0,retryDelay=400,retryWindow=2400,schedule=setTimeout,unschedule=clearTimeout}){
  let key, revision=0, closed=false, blurred=false, pageAway=false, frozen=false, lastPlaying=false;
  let hidden=false, interrupted=false, lastFocused=null, episode=false, pending=false;
  let pauseAt=null, boundaryAt=null, awayAttempted=false, returnAttempted=false, inFlight=null;
  let result='idle', attempts=0, returnCount=0, returnAt=null, timer=null;
  const maxReturn=1+Math.max(0,Math.min(2,Math.floor(foregroundRetries)||0));
  function clearRetry(){if(timer!==null){unschedule(timer);timer=null;}}
  const recent=at=>at!==null&&now()-at>=0&&now()-at<=grace;
  const away=()=>hidden||blurred||pageAway||frozen;
  const reset=()=>{
    clearRetry();returnCount=0;returnAt=null;revision++;episode=false;pending=false;pauseAt=null;boundaryAt=null;lastPlaying=false;
    awayAttempted=false;returnAttempted=false;inFlight=null;result='idle';
  };
  function snapshot(){
    const s=read();
    if(s.key!==key){key=s.key;reset();}
    hidden=!!s.hidden;
    return s;
  }
  function retryLater(s){
    if(closed||timer!==null||inFlight||!episode||!pending||!s.eligible||!s.paused||s.interrupted||interrupted||away()||returnCount>=maxReturn||returnAt===null||now()-returnAt+retryDelay>retryWindow)return;
    const own=revision,activeKey=key;
    timer=schedule(()=>{
      timer=null;
      if(closed||own!==revision||activeKey!==key)return;
      const current=snapshot();
      if(current.key!==activeKey||!current.eligible){reset();return;}
      if(current.interrupted||interrupted||away()||!current.paused||!pending||now()-returnAt>retryWindow)return;
      recover(current,'前台延迟重试',true);
    },retryDelay);
  }
  function recover(s,reason,delayed=false){
    if(closed||!episode||!pending||!s.eligible||!s.paused||s.interrupted||interrupted||frozen||inFlight)return;
    const onReturn=!away();
    if(onReturn){
      if(returnAttempted&&!delayed){retryLater(s);return;}
      if(returnCount>=maxReturn||delayed&&(returnAt===null||now()-returnAt>retryWindow))return;
      if(!returnAttempted)returnAt=now();
      returnAttempted=true;returnCount++;
    }else{if(awayAttempted)return;awayAttempted=true;}
    const own=revision,activeKey=key,job={};
    inFlight=job;attempts++;result='attempting';
    log('恢复尝试 '+(onReturn?'返回前台':'失焦/后台')+'：'+reason);
    // Invoke play immediately in the event handler (some WebKit builds require this).
    let operation;
    try{operation=play({reason,onReturn});}
    catch(error){operation=Promise.reject(error);}
    Promise.resolve(operation).then(()=>{
      if(closed||own!==revision||activeKey!==key||inFlight!==job)return;
      const current=read();
      if(current.key!==activeKey||!current.eligible)return;
      result=current.paused?'still-paused':'play-request-accepted';
      if(!current.paused){pending=false;clearRetry();}
      log('恢复结果：'+result);
    },error=>{
      if(closed||own!==revision||activeKey!==key||inFlight!==job)return;
      result=error?.name||'play-rejected';log('恢复失败：'+result);
    }).finally(()=>{
      if(inFlight!==job)return;
      inFlight=null;
      if(!closed&&own===revision&&activeKey===key){
        // If a hidden retry settled only after focus returned, spend the separate
        // foreground attempt now; same-phase attempts are still bounded.
        const current=snapshot();
        if(current.key===activeKey&&pending)recover(current,'前一次恢复结束');
      }
    });
  }
  function notify(event){
    if(closed)return;
    const wasAway=away(),wasInterrupted=interrupted,s=snapshot(),priorPlaying=lastPlaying;
    lastPlaying=!!s.eligible&&!s.paused;
    interrupted=!!s.interrupted;
    // Some WKWebViews update document.hasFocus() without dispatching window blur.
    // Do not trust an initial false value: require an observed true -> false transition.
    if(typeof s.focused==='boolean'){
      if(lastFocused===true&&s.focused===false)blurred=true;
      if(s.focused===true&&lastFocused===false)blurred=false;
      lastFocused=s.focused;
    }
    if(event==='blur')blurred=true;
    if(event==='focus')blurred=false;
    if(event==='pagehide')pageAway=true;
    if(event==='pageshow'){pageAway=false;frozen=false;blurred=false;}
    if(event==='freeze')frozen=true;
    if(event==='resume'){frozen=false;if(!hidden){blurred=false;pageAway=false;}}
    if(event==='visibility'&&!hidden){blurred=false;pageAway=false;frozen=false;}
    const isAway=away();
    const departing=(!wasAway&&isAway)||(!wasInterrupted&&interrupted);
    const returning=(wasAway&&!isAway)||(wasInterrupted&&!interrupted);
    const lifecycle=departing||returning||['focus','pageshow','resume','visibility','session'].includes(event);
    if(!s.eligible){reset();return;}
    if(event==='playing'&&!s.paused){clearRetry();pending=false;pauseAt=null;result='playing';return;}
    if(departing){
      clearRetry();
      // Never infer intent from an old, unclassified foreground pause.
      if(!s.paused||priorPlaying||recent(pauseAt)||episode&&pending){
        // A genuinely new departure gets a new bounded attempt budget.
        if(!episode||!pending){awayAttempted=false;returnAttempted=false;returnCount=0;returnAt=null;}
        episode=true;boundaryAt=now();
        if(s.paused)pending=true;
      }
    }
    if(event==='pause'&&s.paused){
      pauseAt=now();
      if(episode&&(isAway||interrupted||recent(boundaryAt))||isAway||interrupted){
        episode=true;pending=true;
      }
    }
    // A WebView can suspend without dispatching pause until after restoration.
    if(returning&&episode){boundaryAt=now();if(s.paused)pending=true;}
    const restorationSignal=event==='focus'||event==='pageshow'||event==='resume'||event==='visibility'&&!hidden;
    // Some iOS hosts deliver only the return signal, or report paused media
    // before delivering the corresponding pause event.
    if(restorationSignal&&!isAway&&s.paused&&!episode&&(priorPlaying||recent(pauseAt))){
      episode=true;pending=true;boundaryAt=now();
    }
    // A pause dispatched before blur/visibility is recovered by the departure above.
    if(lifecycle&&episode&&s.paused&&(isAway||returning||recent(boundaryAt)))pending=true;
    // Do not try to start audio during an unload, a frozen document or an interruption.
    if(event!=='pagehide'&&event!=='freeze')recover(s,event);
  }
  return {
    notify,
    cancel:reset,
    destroy(){closed=true;reset();},
    status:()=>({episode,pending,away:away(),interrupted,awayAttempted,returnAttempted,attempts,returnCount,maxReturn,retryScheduled:timer!==null,result,inFlight:!!inFlight}),
  };
}
