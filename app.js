// App bootstrap: wires the wheel, keyboard, drag & drop, backlight, install flow.
import { settings } from './settings.js';
import * as L from './library.js';
import { player, onPlayer } from './player.js';
import { attachWheel } from './wheel.js';
import { click, unlockSound } from './sound.js';
import { $, nav, toast, ListView, ICONS, batteryHTML, showSync, hideSync, actions, applyLook } from './ui.js';
import { createCoverFlow, InfoView } from './views.js';
import { mainMenu, goNowPlaying } from './menus.js';

let syncing = false;

// ---- Sizing -------------------------------------------------------------------
function fit() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const mobile = coarse && Math.min(innerWidth, innerHeight) <= 600;
  document.body.classList.toggle('mobile', mobile);
  const st = getComputedStyle($('#stage'));
  const W = innerWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
  const H = innerHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom);
  const hints = mobile ? 0 : $('#hints').offsetHeight + 18;
  const margin = mobile ? 8 : 40;
  let s = Math.min((W - margin) / 340, (H - hints - margin) / 560);
  if (!mobile) s = Math.min(s, 1.4);
  document.documentElement.style.setProperty('--s', Math.max(0.4, s).toFixed(4));
}

// ---- Backlight ------------------------------------------------------------------
let lightT;
function wake() {
  $('#dimmer').classList.remove('on');
  clearTimeout(lightT);
  if (settings.backlight > 0) lightT = setTimeout(() => $('#dimmer').classList.add('on'), settings.backlight * 1000);
}
function sleepScreen() { clearTimeout(lightT); $('#dimmer').classList.add('on'); }

// ---- Input dispatch ----------------------------------------------------------------
let seekT = null;
function startSeek(dir) {
  stopSeek();
  if (!player.hasQueue()) return;
  let n = 0;
  seekT = setInterval(() => { n++; player.seekBy(dir * (n > 15 ? 8 : 3)); }, 180);
}
function stopSeek() { clearInterval(seekT); seekT = null; }

function unlock() { player.unlock(); unlockSound(); }

function dispatch(act, arg, src) {
  wake();
  if (syncing) return;
  const v = nav.top();
  switch (act) {
    case 'tick': click(); v.scroll?.(arg, src); break;
    case 'rotate': v.rotate?.(arg); break;
    case 'center': v.select?.(); break;
    case 'hold-center': if (v.hold) { click(2); v.hold(); } break;
    case 'menu': if (!v.menu?.()) nav.pop(); break;
    case 'play': if (!v.play?.()) player.toggle(); break;
    case 'next': if (!v.next?.()) player.next(); break;
    case 'prev': if (!v.prev?.()) player.prev(); break;
    case 'hold-next': startSeek(1); break;
    case 'hold-prev': startSeek(-1); break;
    case 'release-next': case 'release-prev': stopSeek(); break;
    case 'hold-play': player.pause(); sleepScreen(); break;
    case 'hold-menu': nav.home(); break;
  }
}

function initWheel() {
  attachWheel($('#wheel'), $('#center'), {
    any() { unlock(); wake(); },
    tick: d => dispatch('tick', d, 'touch'),
    rotate: r => dispatch('rotate', r),
    press: z => dispatch(z),
    hold: z => dispatch('hold-' + z),
    release: z => dispatch('release-' + z),
  });
  // Mouse wheel / trackpad scrolling over the device.
  let acc = 0;
  $('#device').addEventListener('wheel', e => {
    e.preventDefault();
    const step = e.deltaMode === 1 ? 1 : 36;
    acc += e.deltaY;
    while (acc >= step) { acc -= step; dispatch('tick', 1, 'mouse'); }
    while (acc <= -step) { acc += step; dispatch('tick', -1, 'mouse'); }
  }, { passive: false });
  // Tapping the screen picks rows directly.
  $('#viewport').addEventListener('click', e => {
    unlock(); wake();
    if (syncing) return;
    const v = nav.top();
    if (v.tapAt) { v.tapAt(e); return; }
    const row = e.target.closest('.row');
    if (row && v.tap) { click(); v.tap(+row.dataset.i); }
  });
}

const KEYMAP = {
  ArrowUp: ['tick', -1], ArrowDown: ['tick', 1], Enter: 'center', Escape: 'menu', Backspace: 'menu',
  m: 'menu', M: 'menu', ' ': 'play', ArrowLeft: 'prev', ArrowRight: 'next',
};
const HOLDABLE = new Set(['Enter', 'ArrowLeft', 'ArrowRight', ' ', 'Escape']);
const held = {};
function initKeys() {
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    unlock();
    const v = nav.top();
    if (v.key?.(e)) { e.preventDefault(); wake(); return; }
    const inInput = e.target instanceof HTMLInputElement;
    if (inInput && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const m = KEYMAP[e.key];
    if (!m) return;
    e.preventDefault();
    if (Array.isArray(m)) { dispatch(m[0], m[1], 'key'); return; }
    if (HOLDABLE.has(e.key)) {
      if (e.repeat || held[e.key]) return;
      const h = held[e.key] = { fired: false };
      h.t = setTimeout(() => { h.fired = true; dispatch('hold-' + m); }, 550);
      return;
    }
    dispatch(m);
  });
  addEventListener('keyup', e => {
    nav.top()?.keyup?.(e);
    const h = held[e.key];
    if (!h) return;
    delete held[e.key];
    clearTimeout(h.t);
    const m = KEYMAP[e.key];
    dispatch(h.fired ? 'release-' + m : m);
  });
}

// ---- Importing music ----------------------------------------------------------------
async function doImport(files) {
  files = files.filter(L.isAudio);
  if (!files.length) { toast('No audio files found'); return; }
  syncing = true;
  showSync(0, files.length, '');
  let res;
  try { res = await L.importFiles(files, (i, n, name) => showSync(i, n, name)); }
  catch (e) { console.error(e); res = { added: 0, skipped: 0, failed: files.length }; }
  finally { hideSync(); syncing = false; }
  const s = n => (n === 1 ? '' : 's');
  let msg = res.added ? `${res.added} song${s(res.added)} added` : 'No new songs';
  if (res.skipped) msg += ` · ${res.skipped} already here`;
  if (res.failed) msg += ` · ${res.failed} couldn't be read`;
  if (res.quota) msg = `Storage is full — ${res.added} song${s(res.added)} added`;
  toast(msg, 3000);
  navigator.storage?.persist?.().catch(() => {});
  wake();
}

function initFiles() {
  const fileIn = $('#file-in'), folderIn = $('#folder-in');
  const onPick = e => { const f = [...e.target.files]; e.target.value = ''; doImport(f); };
  fileIn.addEventListener('change', onPick);
  folderIn.addEventListener('change', onPick);
  actions.pickFiles = () => fileIn.click();
  actions.pickFolder = () => folderIn.click();
  actions.canPickFolder = 'webkitdirectory' in folderIn && !matchMedia('(pointer: coarse)').matches;

  const drop = $('#drop');
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; drop.classList.add('on'); });
  addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('on'); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    drop.classList.remove('on');
    const files = await L.filesFromDataTransfer(e.dataTransfer);
    doImport(files);
  });

  // "Open with" from the desktop when installed (Chrome/Edge file handling).
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async p => {
      if (!p.files?.length) return;
      const files = await Promise.all(p.files.map(h => h.getFile()));
      doImport(files);
    });
  }
  $('#btn-add').addEventListener('click', () => { unlock(); fileIn.click(); });
  const bf = $('#btn-folder');
  if (actions.canPickFolder) bf.addEventListener('click', () => { unlock(); folderIn.click(); });
  else bf.remove();
}

// ---- Install ------------------------------------------------------------------------
let deferredPrompt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function initInstall() {
  const btn = $('#btn-install');
  const update = () => { btn.hidden = isStandalone(); };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; update(); });
  addEventListener('appinstalled', () => { deferredPrompt = null; update(); toast('Installed!'); });
  btn.addEventListener('click', () => actions.install());
  update();
  actions.install = async () => {
    if (isStandalone()) { toast('Already installed'); return; }
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => {});
      deferredPrompt = null;
      return;
    }
    const ua = navigator.userAgent;
    let how;
    if (isIOS) how = '<p>In <b>Safari</b>, tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</p><p>Open it from your home screen and it runs full screen and offline.</p>';
    else if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) how = '<p>In Safari on Mac choose <b>File › Add to Dock</b>.</p>';
    else if (/Firefox/.test(ua)) how = '<p>Firefox on desktop can’t install web apps. Use Chrome, Edge or Safari, or keep using it in this tab (it still works offline).</p>';
    else how = '<p>Use your browser menu and choose <b>Install Retrowheel</b> (or <b>Add to Home screen</b> on Android).</p>';
    nav.push(new InfoView('Install App', `<h3>Install Retrowheel</h3>${how}<p>Your songs are stored on this device only. Each device keeps its own library.</p>`));
  };
}

// ---- Title bar ------------------------------------------------------------------------
function updateTitleIcon() {
  $('#tb-left').innerHTML = !player.track ? '' : player.playing ? ICONS.play : ICONS.pause;
}
async function initBattery() {
  const el = $('#tb-right');
  el.innerHTML = batteryHTML(1, false);
  if (!navigator.getBattery) return;
  try {
    const b = await navigator.getBattery();
    const upd = () => { el.innerHTML = batteryHTML(b.level, b.charging); };
    upd();
    b.addEventListener('levelchange', upd);
    b.addEventListener('chargingchange', upd);
  } catch { /* not allowed */ }
}

// ---- Landscape Cover Flow (phones turned sideways) ------------------------------------
function initLandscape() {
  const mq = matchMedia('(orientation: landscape) and (max-height: 520px) and (pointer: coarse)');
  const el = $('#cf-land');
  let cf = null;
  const size = () => Math.round(Math.min(innerHeight * 0.52, innerWidth * 0.3));
  const show = () => {
    if (!mq.matches) { el.classList.remove('on'); return; }
    el.classList.add('on');
    if (!cf) {
      cf = createCoverFlow(el, size());
      const hint = document.createElement('div');
      hint.className = 'cf-hint';
      hint.textContent = 'Swipe to browse · tap the cover to play';
      el.appendChild(hint);
      let sx = null, si = 0, moved = false;
      el.addEventListener('pointerdown', e => { unlock(); sx = e.clientX; si = cf.index; moved = false; });
      el.addEventListener('pointermove', e => {
        if (sx === null) return;
        const dx = e.clientX - sx;
        if (Math.abs(dx) > 8) moved = true;
        if (moved && cf.go(si - Math.round(dx / (size() * 0.35)))) click();
      });
      el.addEventListener('pointerup', e => {
        if (sx !== null && !moved) {
          const it = e.target.closest('.cf-item');
          if (it) {
            const k = +it.dataset.k;
            if (k === cf.index) {
              const a = cf.albums[k];
              player.playQueue(a.tracks.map(t => t.id), 0);
              toast(`Playing ${a.name}`);
            } else cf.go(k);
          }
        }
        sx = null;
      });
      el.addEventListener('pointercancel', () => { sx = null; });
    }
    cf.setSize(size());
    cf.set(L.albums());
  };
  mq.addEventListener('change', show);
  addEventListener('resize', () => { if (cf && mq.matches) cf.setSize(size()); });
  L.onLibChange(() => { if (cf && mq.matches) cf.set(L.albums()); });
  show();
}

// ---- Boot -------------------------------------------------------------------------------
async function init() {
  applyLook();
  fit();
  addEventListener('resize', fit);
  addEventListener('orientationchange', () => setTimeout(fit, 250));
  actions.wake = wake;
  initFiles();
  initInstall();
  initWheel();
  initKeys();
  initBattery();

  try { await L.loadLibrary(); }
  catch (e) { console.error(e); toast('Storage is unavailable in this browser mode', 4000); }
  player.restore();
  nav.push(mainMenu(), false);

  L.onLibChange(() => nav.refreshAll());
  onPlayer(t => {
    if (t === 'state' || t === 'track') updateTitleIcon();
    if (t === 'track') { const v = nav.top(); if (v instanceof ListView) v.refresh(); }
    if (t === 'error') toast("Can't play this song");
  });
  updateTitleIcon();
  initLandscape();
  wake();
  fit();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  window.__retrowheel = { L, player, nav, goNowPlaying }; // handy for debugging
}

init();
