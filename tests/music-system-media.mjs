import test from 'node:test';
import assert from 'node:assert/strict';
import {createMediaElement,createClassicMediaSession,releaseSessionOnPause,mediaProfile,applyLegacyLayout,mobileMediaModes} from '../music-system-media.js';
function fixture(){
  const calls=[], handlers=new Map(), elements=[];
  const session={metadata:null,playbackState:'none',setActionHandler(a,h){handlers.set(a,h);calls.push(['action',a,h])},setPositionState(v){calls.push(['position',v])}};
  class Metadata{constructor(data){Object.assign(this,data)}}
  const document={defaultView:{navigator:{mediaSession:session},MediaMetadata:Metadata},body:{append(a){elements.push(a);a.isConnected=true}},createElement(){
    const attrs=new Map();
    return {ownerDocument:document,style:{},isConnected:false,paused:true,duration:NaN,currentTime:0,playbackRate:1,
      remove(){this.isConnected=false},setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)||null},removeAttribute(k){attrs.delete(k)}};
  }};
  const audio=createMediaElement(document,{classic:true});
  const media=createClassicMediaSession(audio);
  const play=()=>{},pause=()=>{};
  media.setHandlers({play,pause});
  const track={title:'真实歌曲',artist:'真实歌手'},cover='https://example.com/cover.jpg';
  return {audio,media,session,calls,handlers,document,elements,track,cover,play,pause};
}
function setup(){
  const f=fixture();f.audio.setAttribute('src','https://example.com/audio.mp3');return f;
}
test('classic mobile audio matches historical DOM and graph remains detached',()=>{
  const {audio,document,elements}=fixture();
  const graph=createMediaElement(document,{attach:false});
  assert.equal(audio.preload,'metadata');assert.equal(audio.style.display,'none');
  assert.equal(audio.playsInline,true);assert.equal(elements.length,1);assert.equal(graph.isConnected,false);
});
test('registers original URL and action handlers before real play without false state',()=>{
  const {media,session,track,cover,handlers,play,pause}=setup();
  media.sync(track,cover,{prepare:true,loading:true});
  assert.equal(session.metadata.title,track.title);
  assert.deepEqual(session.metadata.artwork,[{src:cover}]);
  assert.equal(session.playbackState,'none');
  assert.equal(handlers.get('play'),play);assert.equal(handlers.get('pause'),pause);
});
test('actual play and pause report the actual media state and update progress',()=>{
  const {audio,media,session,track,cover,calls}=setup();
  media.sync(track,cover,{prepare:true});audio.paused=false;audio.duration=180;audio.currentTime=42;
  media.sync(track,cover,{loading:true});
  assert.equal(session.playbackState,'playing');
  assert.deepEqual(calls.at(-1),['position',{duration:180,position:42,playbackRate:1}]);
  audio.paused=true;media.sync(track,cover);assert.equal(session.playbackState,'paused');
});
test('idle saved selection does not claim system media or controls',()=>{
  const {media,session,track,cover,handlers}=fixture();
  media.sync(track,cover);assert.equal(session.metadata,null);assert.equal(handlers.size,0);
});
test('unknown duration is skipped instead of clearing a valid position',()=>{
  const {audio,media,track,cover,calls}=setup();
  media.sync(track,cover,{prepare:true});audio.paused=false;
  media.sync(track,cover);assert.equal(calls.some(c=>c[0]==='position'),false);
});
test('buffering or source replacement does not publish a false pause',()=>{
  const {audio,media,session,track,cover}=setup();
  audio.paused=false;media.sync(track,cover);
  audio.paused=true;media.sync(track,cover,{loading:true});
  audio.removeAttribute('src');media.sync(track,cover,{loading:true});
  assert.equal(session.playbackState,'playing');assert.ok(session.metadata);
  media.sync(null,'');assert.equal(session.metadata,null);assert.equal(session.playbackState,'none');
});
test('lost metadata is restored from the real track after lifecycle transition',()=>{
  const {audio,media,session,track,cover,handlers,play}=setup();
  audio.paused=false;media.sync(track,cover);session.metadata=null;session.playbackState='none';handlers.clear();
  media.sync(track,cover,{rebind:true});
  assert.equal(session.metadata.title,track.title);assert.equal(session.playbackState,'playing');assert.equal(handlers.get('play'),play);
});
test('healthy lifecycle does not rewrite unchanged metadata',()=>{
  const {audio,media,session,track,cover}=setup();
  audio.paused=false;media.sync(track,cover);
  const metadata=session.metadata;media.sync(track,cover);assert.equal(session.metadata,metadata);
});
test('invalid artwork falls back to true title and artist',()=>{
  const {audio,media,session,track}=setup();
  // Override constructor before a new controller is created.
  audio.ownerDocument.defaultView.MediaMetadata=class {constructor(data){if(data.artwork?.length)throw Error('bad artwork');Object.assign(this,data)}};
  const controller=createClassicMediaSession(audio);controller.sync(track,'https://bad.example/cover',{prepare:true});
  assert.equal(session.metadata.title,track.title);assert.equal(session.metadata.artwork,undefined);
  assert.match(controller.status().diagnostic,/纯文本/);
});
test('teardown does not clear another active player metadata or position',()=>{
  const {audio,media,session,track,cover,calls}=setup();
  audio.paused=false;media.sync(track,cover);
  const other={title:'其他播放器'};session.metadata=other;const n=calls.length;
  media.position();media.clear();assert.equal(session.metadata,other);assert.equal(calls.length,n);
});
test('unsupported media API degrades cleanly without blocking actual audio',()=>{
  const {audio,track,cover}=setup();
  audio.ownerDocument.defaultView={navigator:{}};
  const media=createClassicMediaSession(audio);assert.doesNotThrow(()=>media.sync(track,cover));assert.match(media.status().diagnostic,/不可用/);
});

test('mobile playback mode retains session on pause with actual source, releases for empty source or other modes',()=>{
  assert.equal(releaseSessionOnPause({mobile:true,mode:'playback',hasSource:true}),false);
  assert.equal(releaseSessionOnPause({mobile:true,mode:'playback',hasSource:false}),true);
  assert.equal(releaseSessionOnPause({mobile:true,mode:'classic',hasSource:true}),true);
  assert.equal(releaseSessionOnPause({mobile:false,mode:'playback',hasSource:true}),true);
});

test('four distinct mobile profiles preserve explicit previous settings and default to playback on Apple',()=>{
 assert.equal(mobileMediaModes.length,4);
 assert.deepEqual(mobileMediaModes.map(([id])=>mediaProfile(id)),[
  {id:'classic',legacy:false,playback:false},{id:'playback',legacy:false,playback:true},
  {id:'legacy275',legacy:true,playback:false},{id:'legacy275-playback',legacy:true,playback:true}]);
 assert.equal(mediaProfile(undefined,true).id,'playback');
 assert.equal(mediaProfile('classic',true).id,'classic');
 assert.equal(releaseSessionOnPause({mobile:true,mode:'legacy275-playback',hasSource:true}),false);
});
test('legacy layout mounts only an empty second element, and safely removes it on return',()=>{
 const {document}=fixture();const graph=createMediaElement(document,{attach:false});
 applyLegacyLayout(document,graph,true);assert.equal(graph.isConnected,true);assert.equal(graph.preload,'metadata');assert.equal(graph.getAttribute('src'),null);
 applyLegacyLayout(document,graph,false);assert.equal(graph.isConnected,false);assert.equal(graph.getAttribute('src'),null);
});
test('legacy media only registers after real play and does not rebind on unchanged metadata loss',()=>{
 const {media,session,audio,track,cover,calls}=setup();
 media.sync(track,cover,{legacy:true,prepare:true,loading:true});assert.equal(session.metadata,null);
 audio.paused=false;media.sync(track,cover,{legacy:true,loading:true});assert.equal(session.playbackState,'playing');
 const n=calls.filter(c=>c[0]==='action').length;session.metadata=null;
 media.sync(track,cover,{legacy:true,rebind:true});assert.equal(session.metadata,null);assert.equal(calls.filter(c=>c[0]==='action').length,n);
});
