// Deliberate mobile transport taps, independent of sheet drags / OS gestures.
export function createTransportTap({now=()=>Date.now(),edge=44,maxMove=12}={}){
  let press=null,ready=false,blockedUntil=0;
  function cancel(){press=null;ready=false;blockedUntil=now()+800;}
  return {
    down(e){
      ready=false;press=null;
      if(e.isPrimary===false||e.button!==0||e.clientY<edge){cancel();return}
      press={id:e.pointerId,x:e.clientX,y:e.clientY};
    },
    move(e){if(press&&e.pointerId===press.id&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>maxMove)cancel()},
    up(e){
      if(!press||e.pointerId!==press.id)return;
      const valid=Math.hypot(e.clientX-press.x,e.clientY-press.y)<=maxMove;
      press=null;ready=valid;
      if(!valid)cancel();
    },
    cancel,
    allow(e){
      // A new, complete tap is valid even immediately after returning from Notification Center.
      const valid=ready;ready=false;press=null;
      return valid||e.detail===0&&e.isTrusted!==false&&now()>=blockedUntil;
    },
  };
}
