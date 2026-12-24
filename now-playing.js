import { createTransportTap } from './music-gesture.js?v=4.8.11';
import {viewport,playerRect} from './viewport.js';
import { icon } from './icons.js';
import { popover } from './ui-popover.js';
import { createLatestTask } from './music-tasks.js';
export function parseLrc(text) {
  const out = [];
  const offsetMatch = String(text).match(/\[offset:([+-]?\d+)\]/i);
  const offset = Number(offsetMatch ? offsetMatch[1] : 0) / 1000;
  const tag = /\[(\d+):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  for (const line of String(text || '').split(/\r?\n/)) {
    const words = line.replace(/\[[^\]]*\]/g, '').trim();
    if (!words) continue;
    let t;
    while ((t = tag.exec(line))) {
      out.push({
        time: Math.max(0, +t[1] * 60 + +t[2] + Number('0.' + (t[3] || '0')) + offset),
        text: words
      });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

const ICONS = {
  prev: icon('prev', 22), next: icon('next', 22),
  play: icon('play', 28, { weight: 'fill' }), pause: icon('pause', 28, { weight: 'fill' }),
  stop: icon('stop', 24, { weight: 'fill' }),
  lyrics: icon('lyrics', 20), queue: icon('queue', 20)
};
const sizeLabels = { compact: '悬浮卡片', half: '半屏', large: '大半屏' };

export function mountNowPlaying({ D, W, audio, shared, state, toggle, next, play, move, remove, volume, mode, quality, onPlayerGesture }) {
  const panel = D.createElement('section');
  panel.className = 'cap-full-player cap-player-layout';
  panel.dataset.capricornPlayer = "";
  const android = /Android/i.test(W.navigator.userAgent);
  const media = W.matchMedia ? W.matchMedia.bind(W) : () => null;
  const coarse = media('(pointer: coarse)');
  const mobile = android || Boolean(coarse && coarse.matches);
  const apple=/iPhone|iPad|iPod/i.test(W.navigator.userAgent)||(W.navigator.platform==='MacIntel'&&W.navigator.maxTouchPoints>1);
  if(apple)panel.dataset.appleMedia='true';
  const transportTap=createTransportTap();
  let systemAway=false, quietUntil=0;
  const uiQuiet=()=>D.hidden||systemAway||Date.now()<quietUntil;
  const motion = media('(prefers-reduced-motion: reduce)');
  const transparency = media('(prefers-reduced-transparency: reduce)');
  const reduce = () => Boolean((motion && motion.matches) || (transparency && transparency.matches) ||
    (W.navigator.deviceMemory > 0 && W.navigator.deviceMemory <= 4));
  let openedAt = -Infinity;
  let viewportFrame = 0;
  let observedComposer = null;
  const composerObserver = W.ResizeObserver ? new W.ResizeObserver(scheduleViewport) : null;
  function fitViewport() {
    if (panel.hidden || uiQuiet()) return;
    panel.dataset.light = String(Boolean(transparency?.matches));
    const box = viewport(W);
    const computed = W.getComputedStyle(q('.cap-fp-safe'));
    const insets = {
      top: parseFloat(computed.paddingTop) || 0,
      bottom: parseFloat(computed.paddingBottom) || 0,
      left: parseFloat(computed.paddingLeft) || 0,
      right: parseFloat(computed.paddingRight) || 0
    };
    const composer = D.getElementById('send_form') || D.getElementById('send_textarea');
    if (composer !== observedComposer && composerObserver) {
      composerObserver.disconnect();
      if (composer) composerObserver.observe(composer);
      observedComposer = composer;
    }
    if (composer) {
      const bounds = composer.getBoundingClientRect();
      if (bounds.width && bounds.height && bounds.top >= box.y &&
          bounds.top < box.y + box.h && bounds.right > box.x && bounds.left < box.x + box.w) {
        insets.composer = box.y + box.h - bounds.top;
      }
    }
    const rect = playerRect(box, panel.dataset.size, insets, panel.dataset.bilingual === 'true');
    panel.dataset.short = String(rect.h < 375);
    panel.style.setProperty('--cap-rect-x', rect.x + 'px');
    panel.style.setProperty('--cap-rect-y', rect.y + 'px');
    panel.style.setProperty('--cap-rect-w', rect.w + 'px');
    panel.style.setProperty('--cap-rect-h', rect.h + 'px');
  }
  function scheduleViewport() {
    if (viewportFrame || panel.hidden || uiQuiet()) return;
    viewportFrame = W.requestAnimationFrame(() => { viewportFrame = 0; fitViewport(); });
  }
  function mediaListener(query, method) {
    if (!query) return;
    if (query[method + 'EventListener']) query[method + 'EventListener']('change', scheduleViewport);
    else if (query[method + 'Listener']) query[method + 'Listener'](scheduleViewport);
  }
  W.addEventListener('resize', scheduleViewport);
  if (W.visualViewport) {
    W.visualViewport.addEventListener('resize', scheduleViewport);
    W.visualViewport.addEventListener('scroll', scheduleViewport);
  }
  mediaListener(motion, 'add');
  mediaListener(transparency, 'add');
  function quietPlayer() {
    if(!apple||dead)return;
    systemAway=true;
    transportTap.cancel();
    resetSheetGesture();
    dragging=false;delete panel.dataset.seeking;volumeDragging=false;
    if(viewportFrame)W.cancelAnimationFrame(viewportFrame);viewportFrame=0;
    panel.dataset.systemAway='true';
  }
  function resumePlayer(){
    if(D.hidden)return;
    systemAway=false;quietUntil=0;delete panel.dataset.systemAway;
    scheduleViewport();refresh();
  }
  function visibility() { if(D.hidden)quietPlayer();else resumePlayer(); }
  W.addEventListener('blur',quietPlayer);
  W.addEventListener('focus',resumePlayer);
  W.addEventListener('pagehide',quietPlayer);
  W.addEventListener('pageshow',resumePlayer);
  D.addEventListener('visibilitychange', visibility);
  panel.hidden = true;
  panel.setAttribute('aria-label', '声屿播放器');
  function iconControl(attr, label, graphic, extra = '') {
    return '<button type="button" ' + attr + ' aria-label="' + label + '" title="' + label + '" ' +
      extra + '>' + graphic + '</button>';
  }
  panel.innerHTML =
    '<div class="cap-fp-safe" aria-hidden="true"></div>' +
    '<div class="cap-ambient" aria-hidden="true"></div>' +
    '<div class="cap-fp-shell">' +
      '<div class="cap-fp-grabber" data-close title="收起播放器" aria-hidden="true"></div>' +
      '<header class="cap-fp-header">' +
        '<span data-heading class="cap-fp-heading">声屿</span>' +
        iconControl('data-close class="cap-fp-pill"', '收起播放器', icon('down', 19)) +
        iconControl('data-size-switch', '选择播放器尺寸', icon('size', 19), 'aria-haspopup="menu" aria-expanded="false"') +
        iconControl('data-settings', '设置', icon('settings', 19)) +
      '</header>' +
      '<div class="cap-fp-main">' +
        '<div class="cap-art-wrap">' +
          '<img class="cap-art-glow" alt="" aria-hidden="true" hidden>' +
          '<div class="cap-art"><img alt="专辑封面" hidden><span>' + icon('music', 30) + '</span></div>' +
        '</div>' +
        '<div class="cap-meta">' +
          '<div class="cap-meta-text"><h2></h2><p data-artist></p></div>' +
          '<button type="button" class="cap-quality" data-quality aria-label="切换音质" title="切换音质" aria-haspopup="menu" aria-expanded="false"></button>' +
        '</div>' +
        '<div class="cap-transport">' +
          iconControl('data-prev', '上一首', ICONS.prev) +
          iconControl('data-toggle class="cap-play-btn"', '播放', ICONS.play) +
          iconControl('data-next', '下一首', ICONS.next) +
        '</div>' +
      '</div>' +
      '<p data-status role="status" class="cap-fp-status"></p>' +
      '<div class="cap-scrubber">' +
        '<input data-seek type="range" min="0" max="0" step="0.1" aria-label="播放进度">' +
        '<div class="cap-clock-row"><span data-elapsed>0:00</span><span data-duration>0:00</span></div>' +
      '</div>' +
      '<p data-current-lyric class="cap-current-lyric"><span data-line></span><span data-translation hidden></span></p>' +
      '<div data-detail class="cap-fp-detail" hidden></div>' +
      '<small class="cap-color-note">封面跨域限制，已使用模糊封面代替取色</small>' +
      '<nav class="cap-fp-tabs" aria-label="播放工具">' +
        iconControl('data-mode', '播放模式', icon('repeat', 20)) +
        iconControl('data-lyrics', '歌词', ICONS.lyrics, 'aria-pressed="false"') +
        iconControl('data-queue', '播放队列', ICONS.queue, 'aria-pressed="false"') +
        iconControl('data-library', '曲库', icon('library', 20)) +
        iconControl('data-volume-button', '音量', icon('volumeHigh', 20), 'aria-haspopup="dialog" aria-expanded="false"') +
        iconControl('data-compact-more', '更多播放工具', icon('more', 20), 'aria-haspopup="menu" aria-expanded="false"') +
      '</nav>' +
      '<div class="cap-volume-store" hidden>' +
        '<div class="cap-volume-content">' +
          '<label class="cap-volume-label"><span class="cap-vol-title">' + icon('volumeHigh', 15) + '<span>音量</span></span><output data-volume-value></output>' +
            '<input data-volume type="range" min="0" max="1" step="0.01" aria-label="音量"></label>' +
          '<small data-volume-note class="cap-volume-note"></small>' +
        '</div>' +
      '</div>' +
    '</div>';
  D.body.append(panel);

  const q = selector => panel.querySelector(selector);
  const detail = q('[data-detail]');
  const sizeButton = q('[data-size-switch]');
  const qualityButton = q('[data-quality]');
  const volumeButton = q('[data-volume-button]');
  const moreButton = q('[data-compact-more]');
  const volumeStore = q('.cap-volume-store');
  const volumeContent = q('.cap-volume-content');
  const volumeSlider = q('[data-volume]');
  const volumeValue = q('[data-volume-value]');
  const volumeNote = q('[data-volume-note]');
  const volumeGraphic = icon('volumeHigh', 20);
  const muteGraphic = icon('volumeLow', 20);
  const qualityCaret = icon('caret-up-down', 13);
  const qualityLabels = {
    standard: '标准', higher: '高清', exhigh: '极高', lossless: '无损',
    hires: 'Hi-Res', jyeffect: '高清环绕', sky: '沉浸环绕', jymaster: '超清母带'
  };
  const qualityText = D.createElement('span');
  qualityButton.append(qualityText);
  qualityButton.insertAdjacentHTML('beforeend', qualityCaret);
  let size = 'half';
  try {
    const saved = W.localStorage.getItem('capricorn_player_size');
    if (Object.keys(sizeLabels).includes(saved)) size = saved;
  } catch (_) {}
  panel.dataset.size = size;
  sizeButton.title = '当前：' + sizeLabels[size];

  // A local control stays available if the host cannot display a portal.
  let inline = null;
  function closeInline(restoreFocus) {
    if (!inline) return;
    const entry = inline;
    inline = null;
    D.removeEventListener('pointerdown', inlineOutside, true);
    D.removeEventListener('keydown', inlineEscape, true);
    entry.anchor.setAttribute('aria-expanded', 'false');
    if (entry.restore) entry.restore();
    entry.box.remove();
    if (restoreFocus) entry.anchor.focus();
  }
  function inlineOutside(event) {
    if (inline && !inline.box.contains(event.target) && !inline.anchor.contains(event.target)) closeInline(false);
  }
  function inlineEscape(event) {
    if (event.key === 'Escape' && inline) {
      event.preventDefault();
      closeInline(true);
    }
  }
  function showInline(anchor, label, content, restore) {
    const box = D.createElement('div');
    box.className = 'cap-fp-inline';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', label);
    const close = D.createElement('button');
    close.type = 'button';
    close.className = 'cap-fp-inline-close';
    close.textContent = '关闭';
    close.onclick = () => closeInline(true);
    box.append(close, content);
    panel.append(box);
    inline = { anchor, box, restore };
    anchor.setAttribute('aria-expanded', 'true');
    D.addEventListener('pointerdown', inlineOutside, true);
    D.addEventListener('keydown', inlineEscape, true);
    close.focus();
  }
  function closeMenus() {
    popover.closeWithin(panel);
    closeInline(false);
  }
  function openSurface(options, makeFallback) {
    if (inline && inline.anchor === options.anchor) { closeInline(true); return; }
    closeInline(false);
    if (!popover.open(options)) makeFallback();
  }
  function openChoices(anchor, label, items) {
    openSurface({ anchor, label, items }, () => {
      const menu = D.createElement('div');
      menu.className = 'cap-fp-inline-items';
      for (const item of items) {
        const button = D.createElement('button');
        button.type = 'button';
        button.textContent = item.label;
        if (item.checked != null) button.setAttribute('aria-pressed', String(item.checked));
        button.disabled = Boolean(item.disabled);
        button.onclick = () => { closeInline(true); item.action(); };
        menu.append(button);
      }
      showInline(anchor, label, menu);
    });
  }
  function animateFrom(rect, target = panel) {
    if (reduce() || !target.animate) return;
    if (mobile) {
      if (target !== panel) return;
      target.animate([
        { transform: 'translateY(18px) scale(0.97)', opacity: 0.25 },
        { transform: 'none', opacity: 1 }
      ], { duration: 290, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
      return;
    }
    if (!rect || !rect.width || !rect.height) return;
    const bounds = target.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    target.animate([
      { transformOrigin:'top left',
        transform:'translate(' + (rect.left - bounds.left) + 'px,' + (rect.top - bounds.top) +
          'px) scale(' + (rect.width / bounds.width) + ',' + (rect.height / bounds.height) + ')', opacity:.65 },
      { transformOrigin:'top left', transform:'none', opacity:1 }
    ], { duration:320, easing:'cubic-bezier(0.32, 0.72, 0, 1)' });
  }
  function setSize(value) {
    if (size === value) return;
    closeMenus();
    const art = q('.cap-art');
    const before = art.getBoundingClientRect();
    size = value;
    panel.dataset.size = size;
    sizeButton.title = '当前：' + sizeLabels[size];
    if (size === 'large' && !tab) showTab('lyrics');
    else updateTabState();
    fitViewport();
    try { W.localStorage.setItem('capricorn_player_size', size); } catch (_) {}
    animateFrom(before, art);
  }
  // Visibility is committed synchronously; never leave a finished fill-forwards
  // animation masking a reopened player or its launcher.
  function cancelCloseAnim() {
    for (const animation of panel.getAnimations?.() || []) {
      try { animation.cancel(); } catch (_) {}
    }
    panel.classList.remove('is-closing');
    panel.style.transform = '';
  }
  function closePanel() {
    cancelCloseAnim();
    closeMenus();
    panel.hidden = true;
    D.body.removeAttribute('data-cap-player-open');
    if (viewportFrame) W.cancelAnimationFrame(viewportFrame);
    viewportFrame = 0;
    composerObserver?.disconnect();
    observedComposer = null;
    shared.onPlayerClose?.();
  }
  function openAux(name) {
    closePanel(true);
    if (shared.openPlayerAux) shared.openPlayerAux(name);
  }
  function showTab(name) {
    tab = name;
    updateTabState();
    if (tab === 'lyrics') {
      void loadLyrics(true);
      drawLyrics();
    }
    if (tab === 'queue') {
      queueSignature = '';
      queuePage = Math.max(0, Math.floor(state().queueIndex / queuePageSize));
      drawQueue();
    }
  }
  function openCompactDetail(name, label) {
    showTab(name);
    openSurface({
      anchor: moreButton, label, role: 'dialog', content: detail, className: 'cap-fp-detail-popover',
      minWidth: 250, onClose: updateTabState
    }, () => {
      const restore = detail.parentNode;
      detail.hidden = false;
      showInline(moreButton, label, detail, () => { restore.append(detail); updateTabState(); });
    });
    if (!detail.hidden) updateTime();
  }
  function switchMode() {
    if (mode) mode();
    refresh();
  }
  sizeButton.onclick = () => openChoices(sizeButton, '播放器尺寸', Object.keys(sizeLabels).map(value => ({
    label: sizeLabels[value], checked: size === value, action: () => setSize(value)
  })));
  qualityButton.onclick = () => openChoices(qualityButton, '播放音质', Object.keys(qualityLabels).map(level => ({
    label: qualityLabels[level], checked: state().preferredQuality === level, action: () => { if (quality) quality(level); }
  })));
  q('[data-settings]').onclick = event => { event.stopPropagation(); openAux('settings'); };
  q('[data-library]').onclick = () => openAux('library');
  q('[data-mode]').onclick = switchMode;
  moreButton.onclick = () => openChoices(moreButton, '播放工具', [
    { label: '歌词', icon: 'lyrics', action: () => openCompactDetail('lyrics', '同步歌词') },
    { label: '播放队列', icon: 'queue', action: () => openCompactDetail('queue', '播放队列') },
    { label: '音质 · ' + (qualityText.textContent || '音质'), icon: 'sliders-horizontal', disabled: qualityButton.disabled, action: () => openChoices(moreButton, '播放音质', Object.keys(qualityLabels).map(level => ({ label: qualityLabels[level], checked: state().preferredQuality === level, action: () => { if (quality) quality(level); } }))) },
    { label: '播放模式：' + (q('[data-mode]').title || '顺序播放'), icon: 'repeat', action: switchMode },
    { label: '曲库', icon: 'library', action: () => openAux('library') },
    { label: '设置', icon: 'settings', action: () => openAux('settings') }
  ]);
  let volumeDragging = false;
  function updateVolume() {
    const audioState = state();
    const value = audioState.userVolume == null ? audio.volume : audioState.userVolume;
    const percent = Math.round(value * 100) + '%';
    if (!volumeDragging) volumeSlider.value = value;
    volumeSlider.style.setProperty('--cap-vol-progress', percent);
    if (volumeValue.textContent !== percent) {
      volumeValue.textContent = percent;
      volumeSlider.setAttribute('aria-valuetext', percent);
      volumeButton.title = '音量 ' + percent;
    }
    const supports = audioState.volumeSupported !== false;
    const hint = supports ? '' : '当前通道仅支持静音／恢复；滑块保留目标音量，实际音量请用设备音量键。iOS 固定原生直播放以优先保障音频会话。';
    if (volumeNote.textContent !== hint) volumeNote.textContent = hint;
    volumeSlider.title = supports ? '音量' : '目标音量（当前通道实际音量由系统控制）';
    // Keep a functional 0/100 mute toggle in the fallback instead of displaying
    // a disabled control or a misleading continuous-volume slider.
    volumeSlider.disabled = false;
    volumeSlider.step = '0.01';
    volumeSlider.setAttribute('aria-disabled', 'false');
    const muted = String(value === 0);
    if (volumeButton.dataset.muted !== muted) {
      volumeButton.dataset.muted = muted;
      volumeButton.innerHTML = muted === 'true' ? muteGraphic : volumeGraphic;
    }
  }
  function applyVolume() {
    const value = Number(volumeSlider.value);
    volumeSlider.style.setProperty('--cap-vol-progress', Math.round(Math.max(0, Math.min(1, value)) * 100) + '%');
    const before = state().userVolume;
    if (volume && value !== (before == null ? audio.volume : before)) volume(value);
    updateVolume();
  }
  volumeButton.onclick = () => {
    updateVolume();
    openSurface({
      anchor: volumeButton, role: 'dialog', label: '音量', content: volumeContent,
      initialFocus: volumeSlider, minWidth: 216, onClose: () => { volumeDragging = false; }
    }, () => showInline(volumeButton, '音量', volumeContent, () => {
      volumeDragging = false;
      volumeStore.append(volumeContent);
    }));
  };
  volumeSlider.onpointerdown = () => { volumeDragging = true; };
  volumeSlider.oninput = applyVolume;
  volumeSlider.onchange = () => { applyVolume(); volumeDragging = false; };
  volumeSlider.onpointerup = volumeSlider.onpointercancel = volumeSlider.onblur = () => { volumeDragging = false; };

  const img = q('.cap-art img');
  const glowImg = q('.cap-art-glow');
  const ambient = q('.cap-ambient');
  const seek = q('[data-seek]');
  const lyricTasks = createLatestTask();
  const lyricCache = new Map();
  const retirements = new Set();
  const queuePageSize = 60;
  let tab = '', identity = '', lyricIdentity = '', lyricStatus = '';
  let lines = [], active = -1, dead = false, dragging = false;
  let queuePage = 0, queueSignature = '';
  let lastIslandSig = '', manualScrollUntil = 0;
  let bgEpoch = 0, bgURL = null, bgActive = null, bgPending = null, bgFrame = 0, colorProbe = null;
  let coverUrl = '', colorUrl = '', backdropSource = '';
  const backgroundObserver = W.MutationObserver ? new W.MutationObserver(syncBackdrop) : null;
  if (backgroundObserver) backgroundObserver.observe(D.body, { attributes: true, attributeFilter: ['data-cap-bg-source'] });
  panel.dataset.coverState = 'missing';
  ambient.replaceChildren();
  detail.addEventListener('touchstart',()=>{manualScrollUntil=Date.now()+5000},{passive:true});
  detail.addEventListener('wheel',()=>{manualScrollUntil=Date.now()+5000},{passive:true});

  function cancelAmbientLoad(){
    W.cancelAnimationFrame(bgFrame);
    if(!bgPending)return;
    bgPending.onload=bgPending.onerror=null;
    bgPending.removeAttribute('src');
    bgPending=null;
  }
  function retire(layer){
    if(!layer)return;
    layer.style.opacity='0';
    const timer=setTimeout(()=>{retirements.delete(timer);if(layer!==bgActive)layer.remove()},1300);
    retirements.add(timer);
  }
  function setAmbient(url){
    if(url===bgURL)return;
    bgURL=url;
    const epoch=++bgEpoch;
    cancelAmbientLoad();
    panel.dataset.coverState='missing';
    const old=bgActive;
    bgActive=null;
    retire(old);
    if(!url)return;
    panel.dataset.coverState='loading';
    const layer=D.createElement('div'),art=D.createElement('img');
    bgPending=art;
    layer.className='cap-ambient-layer';
    layer.style.opacity='0';
    art.alt='';
    layer.append(art);
    art.onload=()=>{
      if(dead||epoch!==bgEpoch)return;
      bgPending=null;
      panel.dataset.coverState='ready';
      ambient.append(layer);
      bgActive=layer;
      bgFrame=W.requestAnimationFrame(()=>{bgFrame=W.requestAnimationFrame(()=>{
        if(!dead&&bgActive===layer)layer.style.opacity='1';
      })});
    };
    art.onerror=()=>{
      if(dead||epoch!==bgEpoch)return;
      bgPending=null;
      panel.dataset.coverState='missing';
    };
    art.src=url;
  }
  function cancelColorProbe(){
    if(!colorProbe)return;
    colorProbe.onload=colorProbe.onerror=null;
    colorProbe.removeAttribute('src');
    colorProbe=null;
  }
  const defaultCover = new URL('./sound-isle-cover.png', import.meta.url).href;
  img.onload=()=>{
    img.classList.add('is-loaded');
    if (glowImg && img.src) { glowImg.src = img.src; glowImg.hidden = false; }
  };
  img.onerror=()=>{
    img.classList.remove('is-loaded');
    if(img.src !== defaultCover){img.hidden=false;img.src=defaultCover;return;}
    img.hidden=true;
    img.alt='封面加载失败';
    if (glowImg) { glowImg.hidden = true; glowImg.removeAttribute('src'); }
  };
  function syncBackdrop() {
    if (dead || panel.hidden) return;
    const source = D.body.dataset.capBgSource;
    const colored = source === 'color';
    const url = coverUrl;
    setAmbient(colored || source === 'album' ? url : '');
    if (!colored || !url) {
      if (backdropSource !== source || colorUrl) {
        backdropSource = source;
        cancelColorProbe();
        colorUrl = '';
        panel.dataset.colorStatus = 'missing';
        panel.style.removeProperty('--cap-art-color');
      }
      return;
    }
    backdropSource = source;
    if (url === colorUrl) return;
    cancelColorProbe();
    colorUrl = url;
    panel.style.removeProperty('--cap-art-color');
    const probe=new W.Image();
    colorProbe=probe;
    probe.crossOrigin='anonymous';
    panel.dataset.colorStatus='loading';
    probe.onload=()=>{
      if (dead || colorUrl !== url) return;
      colorProbe=null;
      try{
        const canvas=D.createElement('canvas');
        canvas.width=canvas.height=24;
        const context=canvas.getContext('2d');
        context.drawImage(probe,0,0,24,24);
        const pixels=context.getImageData(0,0,24,24).data;
        let red=0,green=0,blue=0,total=0;
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i+3]<128)continue;
          const weight=1+(Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2]))/80;
          red+=pixels[i]*weight;green+=pixels[i+1]*weight;blue+=pixels[i+2]*weight;total+=weight;
        }
        if(!total)throw Error('empty');
        panel.style.setProperty('--cap-art-color',`rgb(${Math.round(red/total)},${Math.round(green/total)},${Math.round(blue/total)})`);
        panel.dataset.colorStatus='ready';
      }catch{panel.dataset.colorStatus='fallback'}
    };
    probe.onerror=()=>{
      if (dead || colorUrl !== url) return;
      colorProbe=null;
      panel.dataset.colorStatus='fallback';
    };
    probe.src=url;
  }
  const clock = n => Number.isFinite(n) ? `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}` : '0:00';
  function button(label, fn) {
    const node = D.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.onclick = fn;
    return node;
  }
  function queueControl(name, label, fn) {
    const node = button('', fn);
    node.innerHTML = icon(name, 18);
    node.title = label;
    node.setAttribute('aria-label', label);
    return node;
  }
  function currentLyricIndex(time) {
    let lo=0,hi=lines.length;
    while(lo<hi){const mid=(lo+hi)>>>1;if(lines[mid].time<=time)lo=mid+1;else hi=mid;}
    return lo-1;
  }
  function emitIsland() {
    if (dead || typeof shared.onIslandUpdate !== 'function') return;
    const track = state().playing;
    const isPlaying = !audio.paused && !audio.ended && !!track;
    const index = isPlaying && lines.length ? currentLyricIndex(audio.currentTime || 0) : -1;
    const lyric = lines[index]?.text || '';
    const translation = lines[index]?.translation || '';
    const fallback = track ? (track.artist ? `${track.title} · ${track.artist}` : track.title) : '声屿';
    const text = lyric || fallback;
    const signature = JSON.stringify([isPlaying,text,translation,track?.coverUrl]);
    if (signature === lastIslandSig) return;
    lastIslandSig = signature;
    shared.onIslandUpdate({playing:isPlaying,lyric,translation,title:track?.title||'声屿',artist:track?.artist||'',text,coverUrl:track?.coverUrl||''});
  }
  function updateTabState() {
    q('[data-lyrics]').setAttribute('aria-pressed', String(tab === 'lyrics'));
    q('[data-queue]').setAttribute('aria-pressed', String(tab === 'queue'));
    panel.dataset.detail = tab;
    detail.hidden = !tab || (size === 'compact' && detail.parentNode === q('.cap-fp-shell'));
  }
  function drawQueue(){
    const {queue,queueRevision,queueIndex,resolving}=state();
    const pages=Math.max(1,Math.ceil(queue.length/queuePageSize));
    queuePage=Math.min(pages-1,Math.max(0,queuePage));
    const signature=JSON.stringify([queueRevision,queueIndex,queuePage,resolving]);
    if(signature===queueSignature)return;
    queueSignature=signature;
    detail.replaceChildren();
    if(!queue.length){detail.textContent='播放队列为空';return;}
    const start=queuePage*queuePageSize,end=Math.min(start+queuePageSize,queue.length);
    const fragment=D.createDocumentFragment();
    for(let i=start;i<end;i++){
      const track=queue[i];
      const row=D.createElement('div');
      row.className='cap-queue-row'+(i===queueIndex?' is-current':'');
      const name = button(track.title + ' — ' + track.artist, () => play(i));
      if (i === queueIndex) {
        name.insertAdjacentHTML('afterbegin', icon('music', 15, { weight: 'fill' }));
        name.setAttribute('aria-current', 'true');
      }
      const up = queueControl('up', '上移', () => move(i, i - 1));
      const down = queueControl('arrowdown', '下移', () => move(i, i + 1));
      const del = queueControl('trash', '移除', () => remove(i));
      del.className = 'cap-fp-danger';
      up.disabled=resolving||i===0;
      down.disabled=resolving||i===queue.length-1;
      del.disabled=resolving||i===queueIndex;
      row.append(name,up,down,del);
      fragment.append(row);
    }
    if(pages>1){
      const nav=D.createElement('div'),label=D.createElement('span');
      nav.className='cap-queue-row';
      const previous=button('上一页',()=>{queuePage--;drawQueue();detail.scrollTop=0});
      const next=button('下一页',()=>{queuePage++;drawQueue();detail.scrollTop=0});
      previous.disabled=queuePage===0;
      next.disabled=queuePage===pages-1;
      label.textContent=`${queuePage+1} / ${pages}`;
      nav.append(previous,label,next);
      fragment.append(nav);
    }
    detail.append(fragment);
  }
  function drawLyrics(){
    if(panel.hidden||tab!=='lyrics')return;
    detail.replaceChildren();
    active=-1;
    if(!lines.length){
      const empty=D.createElement('div');
      empty.className='cap-fp-empty';
      const labels={loading:'正在读取歌词…',missing:'未关联网易云或服务未连接',error:'歌词读取失败，可重新点击歌词重试'};
      empty.textContent=labels[lyricStatus]||'暂无同步歌词';
      detail.append(empty);
      return;
    }
    const fragment=D.createDocumentFragment();
    for(const line of lines){
      const row=button(line.text,()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,line.time)});
      row.className='cap-lyric';
      if(line.translation){
        const text=D.createElement('small');
        text.textContent=line.translation;
        row.append(text);
      }
      fragment.append(row);
    }
    detail.append(fragment);
    updateTime();
  }
  function lyricKey(track){return track?.neteaseId ? JSON.stringify([track.id,track.neteaseId]) : '';}
  async function loadLyrics(retry=false){
    const track=state().playing,key=lyricKey(track);
    if(key!==lyricIdentity){
      lyricIdentity=key;
      lyricTasks.cancel();
      lines=[];
      lyricStatus='';
      active=-1;
    }
    if(lyricStatus==='loading'||lyricStatus==='loaded'||(lyricStatus==='error'&&!retry))return;
    if(!key||!shared.online?.ready()){
      lyricStatus='missing';
      drawLyrics();
      return;
    }
    const task=lyricTasks.start();
    lyricStatus='loading';
    drawLyrics();
    try{
      let data=lyricCache.get(key);
      if(!data)data=await shared.online.get('/music/lyric?id='+encodeURIComponent(track.neteaseId),25000,task.signal);
      if(dead||!task.active()||key!==lyricKey(state().playing))return;
      lyricCache.set(key,data);
      if(lyricCache.size>64)lyricCache.delete(lyricCache.keys().next().value);
      const translations=parseLrc(data.translation);
      let start=0;
      lines=parseLrc(data.lyric).map(line=>{
        while(start<translations.length&&translations[start].time<=line.time-0.15)start++;
        const match=translations[start];
        const translation=match&&Math.abs(match.time-line.time)<0.15&&match.text!==line.text?match.text:'';
        return {...line,translation};
      });
      lyricStatus='loaded';
      if (tab === 'lyrics') drawLyrics();
      else updateTime();
      emitIsland();
    }catch{
      if(!dead&&task.active()){lyricStatus='error';drawLyrics();}
    }
  }
  let lastTimePaint=0;
  function updateTime(){
    if(D.hidden)return;
    emitIsland();
    if(panel.hidden||uiQuiet())return;
    const now=Date.now();if(!dragging && now-lastTimePaint<180)return;lastTimePaint=now;
    const time=audio.currentTime||0,duration=Number.isFinite(audio.duration)?audio.duration:0;
    if(Number(seek.max)!==duration)seek.max=duration;
    if(!dragging)seek.value=time;
    if(!dragging)seek.style.setProperty('--cap-progress',(duration>0?Math.min(100,Math.max(0,time/duration*100)):0)+'%');
    if(!dragging){const elapsed=q('[data-elapsed]');const value=clock(time);if(elapsed.textContent!==value)elapsed.textContent=value;}
    const total=q('[data-duration]');const value=clock(audio.duration);if(total.textContent!==value)total.textContent=value;
    const index = currentLyricIndex(time);
    const current = lines[index];
    const text = current ? current.text : '';
    const translation = current ? current.translation : '';
    const currentLine = q('[data-line]');
    const translatedLine = q('[data-translation]');
    if (currentLine.textContent !== text) currentLine.textContent = text;
    if (translatedLine.textContent !== translation) translatedLine.textContent = translation;
    translatedLine.hidden = !translation;
    const bilingual = String(Boolean(translation));
    if (panel.dataset.bilingual !== bilingual) {
      panel.dataset.bilingual = bilingual;
      if (size === 'compact') fitViewport();
    }
    if(tab!=='lyrics'||detail.hidden||!lines.length||index===active)return;
    detail.children[active]?.classList.remove('active');
    active=index;
    const line=detail.children[index];
    if(line){
      line.classList.add('active');
      if (Date.now() >= manualScrollUntil) {
        const top = detail.scrollTop + line.getBoundingClientRect().top - detail.getBoundingClientRect().top -
          detail.clientHeight / 2 + line.offsetHeight / 2;
        if (reduce() || !detail.scrollTo) detail.scrollTop = top;
        else {
          try { detail.scrollTo({ top, behavior: 'smooth' }); } catch (_) { detail.scrollTop = top; }
        }
      }
    }
  }
  function refresh(){
    if(dead)return;
    const {playing:track,actualQuality,resolving,started,statusText,canChangeQuality,playMode}=state();
    const key=lyricKey(track);
    if(key!==lyricIdentity){
      if(!audio.paused||!panel.hidden)void loadLyrics();
      else{lyricTasks.cancel();lines=[];lyricIdentity='';lyricStatus='';}
    }
    emitIsland();
    if(panel.hidden||uiQuiet())return;
    q('[data-heading]').textContent=resolving?'正在加载':started&&!audio.paused?'正在播放':'声屿';
    q('[data-status]').textContent=statusText||'';
    q('h2').textContent=track?.title||'尚未播放';
    q('[data-artist]').textContent=track?.artist||'选择一首歌曲';
    qualityText.textContent = qualityLabels[actualQuality] || actualQuality || '音质';
    qualityButton.disabled = resolving || !canChangeQuality;
    if (qualityButton.disabled) {
      popover.closeWithin(qualityButton);
      if (inline && inline.anchor === qualityButton) closeInline(false);
    }
    const transport = q('[data-toggle]');
    const transportIcon = resolving ? 'stop' : audio.paused ? 'play' : 'pause';
    const actionLabel = resolving ? '取消加载' : audio.paused ? '播放' : '暂停';
    if (transport.dataset.icon !== transportIcon) {
      transport.dataset.icon = transportIcon;
      transport.innerHTML = ICONS[transportIcon];
      transport.title = actionLabel;
      transport.setAttribute('aria-label', actionLabel);
    }
    panel.dataset.playing=String(!audio.paused);
    panel.dataset.resolving=String(!!resolving);
    const modeButton=q('[data-mode]');
    const modeIcon=playMode==='shuffle'?'shuffle':playMode==='one'?'one':'repeat';
    if(modeButton.dataset.icon!==modeIcon){
      modeButton.innerHTML=icon(modeIcon, 20);
      modeButton.dataset.icon=modeIcon;
      modeButton.title=playMode==='shuffle'?'随机播放':playMode==='one'?'单曲循环':'顺序播放';
      modeButton.setAttribute('aria-label',modeButton.title+'，点击切换');
    }
    const id=JSON.stringify([track?.id,track?.neteaseId,track?.coverUrl]);
    if(id!==identity){
      identity=id;
      img.classList.remove('is-loaded');
      img.hidden=true;
      img.removeAttribute('src');
      if (glowImg) { glowImg.hidden = true; glowImg.removeAttribute('src'); }
      img.alt='专辑封面';
      coverUrl = '';
      try{
        const url=new URL(track?.coverUrl);
        if(url.protocol==='https:'||url.protocol==='http:'){img.hidden=false;img.src=url.href;coverUrl=url.href;}
      }catch{}
      if(!coverUrl){img.hidden=false;img.src=defaultCover;}
      if(img.complete && img.naturalWidth)img.onload();
    }
    syncBackdrop();
    if(tab==='queue')drawQueue();
    updateTime();
  }
  function resetOnline(){
    lyricTasks.cancel();
    lyricCache.clear();
    lyricIdentity='';lyricStatus='';lines=[];active=-1;
    if(tab==='lyrics')void loadLyrics();
    refresh();
  }

  for (const el of panel.querySelectorAll('button[data-close]')) {
    el.onclick = () => closePanel();
  }
  const transportButton=q('[data-toggle]');
  if(apple){
    transportButton.addEventListener('pointerdown',e=>transportTap.down(e));
    transportButton.addEventListener('pointermove',e=>transportTap.move(e));
    transportButton.addEventListener('pointerup',e=>transportTap.up(e));
    transportButton.addEventListener('pointercancel',()=>transportTap.cancel());
  }
  transportButton.onclick=e=>{
    if(apple&&(D.hidden||systemAway||!transportTap.allow(e))){onPlayerGesture?.('拦截非完整播放按钮点击');return}
    toggle?.('player-button');
  };
  // Clean single-tap progression on artwork (no click/dblclick race):
  // compact -> half -> large -> toggle lyrics/cover
  let suppressSheetClick = false;
  q('.cap-art').onclick = () => {
    if (suppressSheetClick) { suppressSheetClick = false; return; }
    if (size === 'compact') setSize('half');
    else if (size === 'half') setSize('large');
    else showTab(tab === 'lyrics' ? '' : 'lyrics');
  };

  // Real Apple Sheet vertical pull gesture across ALL sizes (compact, half, large)
  const sheetOrder = ['compact', 'half', 'large'];
  let sheetDrag = null;
  const grabber = q('.cap-fp-grabber');
  function resetSheetGesture(){
    if(sheetDrag){try{if(panel.hasPointerCapture?.(sheetDrag.id))panel.releasePointerCapture(sheetDrag.id)}catch{}}
    sheetDrag=null;panel.classList.remove('is-sheet-dragging');panel.style.transform='';
  }
  function onSheetDown(event) {
    if(apple&&(uiQuiet()||event.clientY<44||!event.target.closest('.cap-fp-grabber,.cap-fp-heading'))){resetSheetGesture();return}
    if (Date.now()-openedAt < 450) return;
    if (event.button != null && event.button !== 0) return;
    if (event.target.closest('button, input, select, textarea, a, .cap-fp-detail, .cap-fp-inline')) return;
    sheetDrag = {
      id: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      t0: Date.now(),
      dy: 0,
      active: false,
    };
    suppressSheetClick = false;
  }
  function onSheetMove(event) {
    if (!sheetDrag || event.pointerId !== sheetDrag.id) return;
    const dx = event.clientX - sheetDrag.x0;
    const dy = event.clientY - sheetDrag.y0;
    if (!sheetDrag.active) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dy) <= Math.abs(dx) * 1.15) {
        sheetDrag = null;
        return;
      }
      sheetDrag.active = true;
      panel.classList.add('is-sheet-dragging');
      try { panel.setPointerCapture(event.pointerId); } catch (_) {}
    }
    sheetDrag.dy = dy;
    const damped = dy < 0 && size === 'large' ? dy * 0.25 : dy * 0.88;
    panel.style.transform = `translateY(${Math.round(damped)}px)`;
    event.preventDefault();
  }
  function onSheetEnd(event) {
    if (!sheetDrag || event.pointerId !== sheetDrag.id) return;
    const d = sheetDrag;
    sheetDrag = null;
    panel.classList.remove('is-sheet-dragging');
    try { if (panel.hasPointerCapture?.(event.pointerId)) panel.releasePointerCapture(event.pointerId); } catch (_) {}
    if (!d.active) return;
    suppressSheetClick = true;
    const dt = Math.max(1, Date.now() - d.t0);
    const velocity = d.dy / dt;
    const idx = sheetOrder.indexOf(size);
    const downThreshold = size === 'compact' ? 42 : 56;
    const upThreshold = size === 'compact' ? -36 : -48;
    if (d.dy > downThreshold || velocity > 0.45) {
      if (idx > 0) {
        panel.style.transform = '';
        setSize(sheetOrder[idx - 1]);
      } else {
        closePanel();
      }
    } else if (d.dy < upThreshold || velocity < -0.45) {
      panel.style.transform = '';
      if (idx < sheetOrder.length - 1) setSize(sheetOrder[idx + 1]);
    } else {
      panel.style.transform = '';
    }
  }
  panel.addEventListener('pointerdown',e=>{if(apple&&systemAway&&!D.hidden&&e.isTrusted)resumePlayer();},true);
  panel.addEventListener('pointerdown', onSheetDown);
  panel.addEventListener('pointermove', onSheetMove);
  panel.addEventListener('pointerup', onSheetEnd);
  panel.addEventListener('pointercancel', () => {
    resetSheetGesture();
    if(apple){transportTap.cancel();quietUntil=Date.now()+350;onPlayerGesture?.('播放器 pointercancel');}
  });
  if (grabber) {
    grabber.onclick = event => {
      if (suppressSheetClick) { suppressSheetClick = false; event.preventDefault(); return; }
      if(Date.now()-openedAt >= 450) closePanel();
    };
  }

  // Global keyboard shortcuts while player is open (Space, ArrowLeft/Right ±5s, Esc)
  function onDocKeyDown(event) {
    if (panel.hidden || uiQuiet() || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (D.querySelector('.cap-dialog-overlay, .cap-ui-portal, .shiyi-overlay, .cap-song-picker-overlay, .cap-recall')) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
    } else if (event.key === ' ' && tag !== 'BUTTON') {
      event.preventDefault();
      toggle?.('player-keyboard');
    } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && Number.isFinite(audio.duration)) {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 5 : -5;
      audio.currentTime = Math.max(0, Math.min(audio.duration, (audio.currentTime || 0) + delta));
      updateTime();
    }
  }
  D.addEventListener('keydown', onDocKeyDown);
  q('[data-prev]').onclick = () => next(-1);
  q('[data-next]').onclick = () => next(1);
  q('[data-lyrics]').onclick = () => { showTab(tab === 'lyrics' ? '' : 'lyrics'); };
  q('[data-queue]').onclick = () => { showTab(tab==='queue'?(size==='large'?'lyrics':''):'queue'); };
  const endSeek = () => { dragging = false; delete panel.dataset.seeking; };
  seek.oninput = () => {
    dragging = true;
    panel.dataset.seeking = 'true';
    const dur = Number(seek.max) || 0;
    seek.style.setProperty('--cap-progress', (dur > 0 ? (Number(seek.value) / dur) * 100 : 0) + '%');
    q('[data-elapsed]').textContent = clock(Number(seek.value));
  };
  seek.onchange = () => {
    if (uiQuiet()){endSeek();return;}
    if (Number.isFinite(audio.duration)) audio.currentTime = Number(seek.value);
    endSeek();
  };
  seek.onpointerup = endSeek;
  seek.onpointercancel = endSeek;

  const events = ['timeupdate', 'durationchange', 'play', 'pause', 'ended', 'loadedmetadata', 'volumechange'];
  const onTime=()=>updateTime(); for (const ev of events) audio.addEventListener(ev, ev==='timeupdate'?onTime:refresh);
  emitIsland();
  return {
    open() {
      cancelCloseAnim();
      if (!panel.isConnected) D.body.append(panel);
      if (!panel.hidden) { D.body.dataset.capPlayerOpen='true'; return; }
      const island = D.querySelector('#capricorn-hub .cap-island');
      openedAt=Date.now();
      panel.hidden = false;
      D.body.dataset.capPlayerOpen='true';
      fitViewport();
      manualScrollUntil = 0;
      showTab(tab || (size === 'large' ? 'lyrics' : ''));
      refresh();
      const openingRect=W.__soundIsleOpenOrigin || (island && island.getBoundingClientRect());
      delete W.__soundIsleOpenOrigin;
      // Mobile WebViews can stall compositing animated backdrop-filter layers.
      if (!mobile) animateFrom(openingRect);
    },
    close: closePanel,
    isOpen: () => !panel.hidden,
    refresh,resetOnline,
    destroy(){
      dead=true;
      closeMenus();
      if (composerObserver) composerObserver.disconnect();
      if (backgroundObserver) backgroundObserver.disconnect();
      lyricTasks.cancel();
      cancelAmbientLoad();
      cancelColorProbe();
      for(const timer of retirements)clearTimeout(timer);
      W.cancelAnimationFrame(viewportFrame);
      W.removeEventListener('resize',scheduleViewport);
      W.visualViewport?.removeEventListener('resize',scheduleViewport);
      W.visualViewport?.removeEventListener('scroll',scheduleViewport);
      mediaListener(motion, 'remove');
      mediaListener(transparency, 'remove');
      cancelCloseAnim();
      D.removeEventListener('keydown', onDocKeyDown);
      D.removeEventListener('visibilitychange',visibility);
      W.removeEventListener('blur',quietPlayer);W.removeEventListener('focus',resumePlayer);
      W.removeEventListener('pagehide',quietPlayer);W.removeEventListener('pageshow',resumePlayer);
      for(const event of events)audio.removeEventListener(event,event==='timeupdate'?onTime:refresh);
      img.onload=img.onerror=null;
      img.removeAttribute('src');
      D.body.removeAttribute('data-cap-player-open');
      panel.remove();
    }
  };
}
