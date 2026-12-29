(() => {
  'use strict';
  if (window.__udemySpeedSlider) return;
  window.__udemySpeedSlider = true;

  const MIN = 0.25, MAX = 4, STEP = 0.05;
  const PRESETS = [1, 1.5, 2, 2.5, 3, 4];
  const HIDE_AFTER_MS = 2500;
  const EDGE_GAP = 12; // px between the slider and the edge of the video
  const MENU = '[data-purpose="playback-rate-menu"]';     // Udemy's own speed list
  const BUTTON = '[data-purpose="playback-rate-button"]'; // the "2x" that opens it

  const store = globalThis.chrome?.storage?.local;
  const clamp = (n) => Math.round(Math.min(MAX, Math.max(MIN, n)) * 100) / 100;

  let speed = 1;
  let chosen = false; // until the user picks a speed here, follow Udemy's own setting
  let video = null;
  let mount = null;
  let docked = false; // true when the slider sits inside Udemy's own speed menu
  let hideTimer = 0;
  let saveTimer = 0;
  let nativePickAt = 0; // last time the user picked a speed in Udemy's own menu

  // ---------- UI (shadow DOM, so Udemy's styles and ours never mix) ----------
  const host = document.createElement('div');
  host.id = 'udemy-speed-slider';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { position: absolute; top: 12px; right: 12px; z-index: 2147483647; font: 500 13px/1.2 system-ui, sans-serif; color: #fff; transition: opacity .2s; }
      :host(.idle) { opacity: 0; pointer-events: none; }
      :host(.docked) { display: block; position: static; opacity: 1; pointer-events: auto; }
      :host(.docked) #pill { display: none; }
      :host(.docked) #panel { display: block; margin: 0; background: none; }
      * { box-sizing: border-box; }
      button { font: inherit; color: inherit; border: 0; cursor: pointer; background: rgba(255,255,255,.14); }
      button:hover { background: rgba(255,255,255,.28); }
      button:focus-visible, input:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
      #pill { display: block; margin-left: auto; padding: 8px 12px; border-radius: 18px;
              background: rgba(15,15,15,.8); font-weight: 600; font-variant-numeric: tabular-nums; }
      #pill:hover { background: rgba(50,50,50,.9); }
      #panel { width: 290px; margin-top: 8px; padding: 16px; border-radius: 12px; background: rgba(28,28,28,.95); }
      #panel[hidden] { display: none; }
      #value { text-align: center; font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
      #left { min-height: 16px; margin: 4px 0 12px; text-align: center; color: rgba(255,255,255,.75); font-variant-numeric: tabular-nums; }
      .row { display: flex; align-items: center; gap: 10px; }
      .round { flex: none; width: 32px; height: 32px; padding: 0; border-radius: 50%; font-size: 18px; }
      #slider { flex: 1; min-width: 0; height: 20px; margin: 0; background: none; cursor: pointer; -webkit-appearance: none; }
      #slider::-webkit-slider-runnable-track { height: 4px; border-radius: 2px;
        background: linear-gradient(to right, #fff var(--fill, 0%), rgba(255,255,255,.3) var(--fill, 0%)); }
      #slider::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 50%; background: #fff; }
      #presets { display: flex; gap: 6px; margin-top: 14px; }
      #presets button { flex: 1; padding: 7px 0; border-radius: 14px; font-size: 12px; }
      #presets button.on { background: #fff; color: #0f0f0f; }
    </style>
    <button id="pill" type="button" aria-expanded="false" title="Playback speed (Shift+&lt; / Shift+&gt;)"></button>
    <div id="panel" role="group" aria-label="Playback speed" hidden>
      <div id="value" aria-live="polite"></div>
      <div id="left"></div>
      <div class="row">
        <button class="round" id="down" type="button" aria-label="Slower">&minus;</button>
        <input id="slider" type="range" min="${MIN}" max="${MAX}" step="${STEP}" aria-label="Playback speed">
        <button class="round" id="up" type="button" aria-label="Faster">+</button>
      </div>
      <div id="presets">${PRESETS.map((p) => `<button type="button" data-s="${p}">${p}x</button>`).join('')}</div>
    </div>`;
  // Udemy's fixed speeds are replaced by the slider while it is docked.
  const pageStyle = document.createElement('style');
  pageStyle.textContent = `${MENU}:has(> #${host.id}) > :not(#${host.id}) { display: none !important; }`;
  document.head.append(pageStyle);

  const $ = (id) => root.getElementById(id);
  const pill = $('pill'), panel = $('panel'), slider = $('slider');

  function render() {
    pill.textContent = `${speed}x`;
    $('value').textContent = `${speed.toFixed(2)}x`;
    slider.value = speed;
    slider.setAttribute('aria-valuetext', `${speed}x`);
    slider.style.setProperty('--fill', `${((speed - MIN) / (MAX - MIN)) * 100}%`);
    for (const b of $('presets').children) b.classList.toggle('on', Number(b.dataset.s) === speed);
    labelUdemyButton();
    renderTimeLeft();
  }

  // Real time needed to finish the video at the chosen speed.
  function formatTimeLeft(seconds) {
    if (seconds < 1) return 'Finished';
    if (seconds < 60) return `${Math.ceil(seconds)} sec left`;
    const mins = Math.ceil(seconds / 60);
    if (mins < 60) return `${mins} min left`;
    return `${Math.floor(mins / 60)} hr${mins % 60 ? ` ${mins % 60} min` : ''} left`;
  }

  function renderTimeLeft() {
    const known = video && Number.isFinite(video.duration);
    const text = known ? formatTimeLeft((video.duration - video.currentTime) / speed) : '';
    if ($('left').textContent !== text) $('left').textContent = text;
  }

  // Udemy's button only knows its own speeds, so show the real one on it.
  function labelUdemyButton() {
    const btn = docked && document.querySelector(BUTTON);
    if (!btn) return;
    const walk = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode;
      if (/^\s*[\d.]+x\s*$/i.test(n.nodeValue) && n.nodeValue !== `${speed}x`) n.nodeValue = `${speed}x`;
    }
  }

  // ---------- Speed ----------
  let applied = []; // recent forced changes, so we can never fight the player in a loop

  function apply() {
    // The player sets rate 0 while buffering and restores it itself: leave that alone.
    if (!video || video.playbackRate === 0 || Math.abs(video.playbackRate - speed) <= 0.001) return;
    if (chosen) {
      const now = Date.now();
      applied = applied.filter((t) => now - t < 1000);
      if (applied.length >= 30) return; // attach() retries within a second
      applied.push(now);
      video.playbackRate = speed;
    } else { speed = clamp(video.playbackRate); render(); }
  }

  function setSpeed(next) {
    chosen = true;
    speed = clamp(next);
    apply();
    render();
    wake();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store?.set({ speed }), 200);
  }

  function togglePanel(open = panel.hidden) {
    panel.hidden = !open;
    pill.setAttribute('aria-expanded', String(open));
    wake();
  }

  // Show the button on mouse movement; fade it with the player's own controls.
  function wake() {
    host.classList.remove('idle');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (panel.hidden && video && !video.paused) host.classList.add('idle');
    }, HIDE_AFTER_MS);
  }

  pill.addEventListener('click', () => togglePanel());
  slider.addEventListener('input', () => setSpeed(Number(slider.value)));
  $('down').addEventListener('click', () => setSpeed(speed - STEP));
  $('up').addEventListener('click', () => setSpeed(speed + STEP));
  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setSpeed(Number(b.dataset.s));
  });

  // Keep our clicks and keys away from the player (they'd pause or seek it).
  for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup',
    'touchstart', 'touchend', 'keydown', 'keyup', 'keypress']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  // ---------- Page events ----------
  document.addEventListener('pointerdown', (e) => {
    if (!docked && !panel.hidden && !e.composedPath().includes(host)) togglePanel(false);
  }, true);

  document.addEventListener('click', (e) => {
    if (e.target.closest?.(BUTTON)) setTimeout(attach);
    const item = e.target.closest?.('button, li, [role^="menuitem"]');
    if (item && /^\d+(\.\d+)?x$/i.test(item.textContent.trim())) nativePickAt = Date.now();
  }, true);

  window.addEventListener('keydown', (e) => {
    if (!docked && e.key === 'Escape' && !panel.hidden) return togglePanel(false);
    if (!video || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.composedPath()[0];
    if (t?.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t?.tagName) ||
        (t?.tagName === 'INPUT' && t !== slider)) return;
    if (e.code === 'Period') setSpeed(speed + 0.25);
    else if (e.code === 'Comma') setSpeed(speed - 0.25);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  document.addEventListener('mousemove', (e) => {
    if (mount?.contains(e.target)) wake();
  }, { capture: true, passive: true });

  // Media events don't bubble but can be captured. Udemy resets the rate on each lecture.
  document.addEventListener('ratechange', (e) => {
    if (e.target !== video || video.playbackRate === 0 || Math.abs(video.playbackRate - speed) <= 0.001) return;
    if (Date.now() - nativePickAt < 1000) setSpeed(video.playbackRate);
    else apply();
  }, true);
  for (const type of ['loadedmetadata', 'play', 'playing']) {
    document.addEventListener(type, () => { attach(); apply(); wake(); }, true);
  }
  for (const type of ['timeupdate', 'seeking', 'durationchange']) {
    document.addEventListener(type, (e) => { if (e.target === video) renderTimeLeft(); }, true);
  }
  document.addEventListener('pause', wake, true);
  document.addEventListener('fullscreenchange', attach);

  // Udemy centres the menu on its button, which pushes our wider panel off the
  // left edge. Shift the popup so it always stays inside the video.
  function fitMenu() {
    if (!docked || !video || !host.offsetWidth) return;
    let box = host.parentElement;
    while (box && getComputedStyle(box).position !== 'absolute') box = box.parentElement;
    if (!box || box.contains(video)) return;
    box.style.translate = 'none';
    const b = box.getBoundingClientRect(), v = video.getBoundingClientRect();
    const shift = Math.max(v.left + EDGE_GAP - b.left, Math.min(0, v.right - EDGE_GAP - b.right));
    box.style.translate = `${Math.round(shift)}px 0`;
  }
  new ResizeObserver(fitMenu).observe(host); // fires each time the menu opens
  window.addEventListener('resize', fitMenu);

  // ---------- Attach to the current player ----------
  function pickVideo() {
    const vids = [...document.querySelectorAll('video')].filter((v) => v.offsetWidth >= 200);
    return vids.find((v) => !v.paused) || (vids.includes(video) ? video : vids[0]) || null;
  }

  function pickMount(v) {
    const menu = document.querySelector(MENU);
    if (menu) return menu;
    const fs = document.fullscreenElement;
    if (fs && fs !== v && fs.contains(v)) return fs;
    return v.closest('[data-purpose="media-player-container"], [class*="video-player--container"], [class*="shaka-video-container"], .video-js') || v.parentElement;
  }

  function attach() {
    const v = pickVideo();
    if (!v) {
      host.remove();
      video = mount = null;
      return;
    }
    const m = pickMount(v);
    if (v !== video) { video = v; wake(); }
    apply();
    renderTimeLeft();
    if (m !== mount || host.parentElement !== m) {
      mount = m;
      docked = m.matches(MENU);
      host.classList.toggle('docked', docked);
      if (!docked && getComputedStyle(m).position === 'static') m.style.position = 'relative';
      m.append(host);
      wake();
    }
    labelUdemyButton();
  }

  function start() {
    render();
    attach();
    setInterval(attach, 1000); // Udemy swaps players without page loads
  }

  // Keep other open Udemy tabs in step.
  globalThis.chrome?.storage?.onChanged?.addListener((c, area) => {
    if (area === 'local' && c.speed && c.speed.newValue !== speed) {
      chosen = true;
      speed = clamp(c.speed.newValue);
      apply();
      render();
    }
  });

  if (store) {
    store.get('speed').then((s) => {
      if (Number(s.speed)) { chosen = true; speed = clamp(Number(s.speed)); }
      start();
    }, start);
  } else start();
})();
