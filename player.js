// Playback engine: queue, shuffle/repeat, EQ, volume, lock-screen controls.
import { lib, getFile, saveTrack, artUrl } from './library.js';
import { settings, saveSettings } from './settings.js';

export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  'Off':            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Acoustic':       [4, 4, 3, 1, 1, 1, 3, 3, 3, 2],
  'Bass Booster':   [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
  'Bass Reducer':   [-6, -5, -4, -2, -1, 0, 0, 0, 0, 0],
  'Classical':      [4, 3, 2, 1, -1, -1, 0, 2, 3, 3],
  'Dance':          [4, 6, 4, 0, 1, 2, 4, 4, 3, 0],
  'Electronic':     [4, 3, 1, 0, -2, 2, 1, 2, 4, 5],
  'Hip-Hop':        [5, 4, 1, 3, -1, -1, 1, -1, 2, 3],
  'Jazz':           [4, 3, 1, 2, -2, -2, 0, 1, 3, 4],
  'Late Night':     [4, 3, 2, 0, -1, 0, 1, 2, 2, 1],
  'Latin':          [2, 1, 0, 0, -1, -1, -1, 0, 3, 4],
  'Loudness':       [6, 4, 0, 0, -2, 0, -1, -5, 5, 1],
  'Lounge':         [-3, -1, -1, 1, 4, 2, 0, -2, 2, 1],
  'Piano':          [3, 2, 0, 2, 3, 1, 3, 4, 3, 3],
  'Pop':            [-2, -1, 0, 2, 4, 4, 2, 0, -1, -2],
  'R&B':            [3, 7, 6, 1, -2, -1, 2, 3, 3, 4],
  'Rock':           [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  'Small Speakers': [5, 4, 4, 3, 2, 1, 0, -1, -2, -3],
  'Spoken Word':    [-4, -1, 0, 1, 3, 4, 4, 3, 2, 0],
  'Treble Booster': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  'Treble Reducer': [0, 0, 0, 0, 0, -1, -2, -4, -5, -6],
  'Vocal Booster':  [-2, -3, -3, 1, 4, 4, 3, 1, 0, -2],
};

const audio = new Audio();
audio.preload = 'auto';

let srcUrl = null;      // object URL of the loaded song
let loadedId = null;    // id of the song currently in the <audio> element
let loadToken = 0;
let resumeAt = 0;       // position to resume at when the queue was restored
let errorStreak = 0;
let ctx = null, filters = null, preamp = null, gainNode = null;

// iOS ignores audio.volume; detect it so the UI can say so.
const volSupported = (() => { try { const a = new Audio(); a.volume = 0.5; return Math.abs(a.volume - 0.5) < 0.01; } catch { return false; } })();

const subs = new Set();
const emit = type => subs.forEach(f => { try { f(type); } catch (e) { console.error(e); } });
export const onPlayer = f => { subs.add(f); return () => subs.delete(f); };

const shuffled = arr => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

function silentWav() {
  const n = 800, sr = 8000, b = new ArrayBuffer(44 + n), v = new DataView(b);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
let unlocked = false;

export const player = {
  queue: [], orig: [], index: -1, audio,

  get track() { return lib.byId.get(this.queue[this.index]) || null; },
  get playing() { return !!loadedId && !audio.paused; },
  get time() { return loadedId ? audio.currentTime || 0 : resumeAt; },
  get duration() {
    const d = audio.duration;
    return loadedId && isFinite(d) && d > 0 ? d : (this.track?.duration || 0);
  },
  hasQueue() { return this.queue.length > 0 && this.index >= 0; },

  // Mobile browsers only allow audio started from a tap. Call on the first tap
  // so later (async) plays are allowed.
  unlock() {
    if (unlocked) return;
    unlocked = true;
    if (loadedId) return;
    try {
      audio.src = silentWav();
      const p = audio.play();
      if (p) p.then(() => { if (!loadedId) audio.pause(); }).catch(() => {});
    } catch { /* ignore */ }
  },

  // start = -1 means "shuffle everything".
  async playQueue(ids, start = 0, opts = {}) {
    if (!ids.length) return;
    const shuffle = opts.shuffle ?? settings.shuffle;
    this.orig = [...ids];
    let q, idx = 0;
    if (start < 0) q = shuffled(ids);
    else if (shuffle) { q = shuffled(ids.filter((_, i) => i !== start)); q.unshift(ids[start]); }
    else { q = [...ids]; idx = start; }
    this.queue = q;
    emit('queue');
    await this.load(idx, true);
  },

  async load(i, autoplay, startAt = 0) {
    const id = this.queue[i];
    if (id === undefined) return;
    const token = ++loadToken;
    this.index = i;
    let blob = null;
    try { blob = await getFile(id); } catch (e) { console.warn(e); }
    if (token !== loadToken) return;
    if (!blob) { emit('error'); return; }
    if (srcUrl) URL.revokeObjectURL(srcUrl);
    srcUrl = URL.createObjectURL(blob);
    loadedId = id;
    audio.src = srcUrl;
    if (startAt > 0) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = startAt; } catch { /* */ } }, { once: true });
    resumeAt = 0;
    updateSession();
    emit('track');
    persistSoon();
    if (autoplay) await this.play();
  },

  async play() {
    if (!loadedId) { if (this.hasQueue()) return this.load(this.index, true, resumeAt); return; }
    if (settings.eq !== 'Off') ensureGraph();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    try { await audio.play(); } catch (e) { if (e.name !== 'AbortError') console.warn('play failed', e); }
  },
  pause() { audio.pause(); },
  toggle() { if (this.playing) this.pause(); else this.play(); },

  next(auto = false) {
    if (!this.hasQueue()) return;
    const wasPlaying = auto || this.playing;
    let i = this.index + 1;
    if (i >= this.queue.length) {
      if (settings.repeat === 'all') i = 0;
      else { if (auto) this.load(0, false); return; }
    }
    this.load(i, wasPlaying);
  },
  prev() {
    if (!this.hasQueue()) return;
    if (this.time > 3) { this.seek(0); return; }
    const wasPlaying = this.playing;
    let i = this.index - 1;
    if (i < 0) i = settings.repeat === 'all' ? this.queue.length - 1 : 0;
    this.load(i, wasPlaying);
  },
  seek(t) {
    if (!loadedId) { resumeAt = Math.max(0, Math.min(t, this.duration || t)); emit('time'); return; }
    const d = this.duration;
    try { audio.currentTime = Math.max(0, d ? Math.min(d - 0.25, t) : t); } catch { /* */ }
    emit('time');
  },
  seekBy(dt) { this.seek(this.time + dt); },

  setVolume(v) {
    settings.volume = Math.max(0, Math.min(1, v));
    applyVolume();
    saveVolumeSoon();
    emit('volume');
  },
  volumeControllable() { return volSupported || !!gainNode; },

  setShuffle(on) {
    settings.shuffle = on;
    saveSettings();
    if (this.hasQueue()) {
      const cur = this.queue[this.index];
      if (on) { this.queue = [cur, ...shuffled(this.orig.filter(x => x !== cur))]; this.index = 0; }
      else { this.queue = [...this.orig]; this.index = Math.max(0, this.queue.indexOf(cur)); }
      persistSoon();
    }
    emit('queue');
  },
  setRepeat(r) { settings.repeat = r; saveSettings(); emit('queue'); },
  setEQ(name, persist = true) {
    settings.eq = name;
    if (persist) saveSettings();
    if (name !== 'Off') ensureGraph();
    applyEQ();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  },

  removeTracks(ids) {
    const s = new Set(ids);
    const cur = this.queue[this.index];
    this.orig = this.orig.filter(x => !s.has(x));
    this.queue = this.queue.filter(x => !s.has(x));
    if (s.has(cur)) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      loadedId = null;
      resumeAt = 0;
      this.index = this.queue.length ? Math.min(this.index, this.queue.length - 1) : -1;
      updateSession();
    } else this.index = this.queue.indexOf(cur);
    persistSoon();
    emit('track');
    emit('queue');
  },

  restore() {
    try {
      const s = JSON.parse(localStorage.getItem('rw.state') || 'null');
      if (!s) return;
      const ok = id => lib.byId.has(id);
      const cur = s.queue?.[s.index];
      this.queue = (s.queue || []).filter(ok);
      this.orig = (s.orig || []).filter(ok);
      if (!this.orig.length) this.orig = [...this.queue];
      this.index = this.queue.indexOf(cur);
      if (this.index < 0) { this.index = this.queue.length ? 0 : -1; resumeAt = 0; }
      else resumeAt = s.time || 0;
      if (this.track) updateSession();
      emit('track');
    } catch { /* ignore */ }
  },
};

// ---- Web Audio graph (only built when the EQ is used) -------------------
// Routing audio through Web Audio can stop background playback on some
// phones, so the plain <audio> path is used until an EQ preset is chosen.
function ensureGraph() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC();
    const src = ctx.createMediaElementSource(audio);
    preamp = ctx.createGain();
    filters = EQ_FREQS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.0;
      return b;
    });
    gainNode = ctx.createGain();
    src.connect(preamp);
    let node = preamp;
    for (const f of filters) { node.connect(f); node = f; }
    node.connect(gainNode);
    gainNode.connect(ctx.destination);
    applyEQ();
    applyVolume();
  } catch (e) { console.warn('EQ unavailable', e); ctx = null; filters = null; gainNode = null; }
}
function applyEQ() {
  if (!filters) return;
  const g = EQ_PRESETS[settings.eq] || EQ_PRESETS.Off;
  filters.forEach((f, i) => { f.gain.value = g[i]; });
  preamp.gain.value = Math.pow(10, -Math.max(0, ...g) * 0.6 / 20);
}
function applyVolume() {
  const v = settings.volume * settings.volume; // gentler curve
  if (gainNode) { gainNode.gain.value = v; if (volSupported) audio.volume = 1; }
  else if (volSupported) audio.volume = v;
}
applyVolume();
let volT;
const saveVolumeSoon = () => { clearTimeout(volT); volT = setTimeout(saveSettings, 400); };

// ---- Persistence ---------------------------------------------------------
let persistT, lastPersist = 0;
function persistNow() {
  try {
    localStorage.setItem('rw.state', JSON.stringify({ queue: player.queue, orig: player.orig, index: player.index, time: player.time }));
  } catch { /* quota */ }
}
function persistSoon() { clearTimeout(persistT); persistT = setTimeout(persistNow, 400); }
addEventListener('pagehide', persistNow);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persistNow();
  else if (ctx && ctx.state !== 'running' && player.playing) ctx.resume().catch(() => {});
});

// ---- Media Session (lock screen, headphones, media keys) ----------------
const ms = navigator.mediaSession;
function updateSession() {
  if (!ms) return;
  const t = player.track;
  if (!t) { ms.metadata = null; return; }
  const art = artUrl(t);
  try {
    ms.metadata = new MediaMetadata({
      title: t.title || 'Untitled', artist: t.artist || '', album: t.album || '',
      artwork: art
        ? [{ src: art, sizes: '512x512', type: t.art.type || 'image/jpeg' }]
        : [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }],
    });
  } catch { /* unsupported */ }
}
function updatePosition() {
  if (!ms || !ms.setPositionState) return;
  const d = player.duration;
  if (!d) return;
  try { ms.setPositionState({ duration: d, playbackRate: audio.playbackRate || 1, position: Math.min(player.time, d) }); } catch { /* */ }
}
if (ms) {
  const h = (a, f) => { try { ms.setActionHandler(a, f); } catch { /* unsupported action */ } };
  h('play', () => player.play());
  h('pause', () => player.pause());
  h('stop', () => player.pause());
  h('previoustrack', () => player.prev());
  h('nexttrack', () => player.next());
  h('seekto', d => player.seek(d.seekTime));
  // No seekforward/backward handlers: on iOS they replace the prev/next buttons.
}

// ---- Audio element events -----------------------------------------------
let lastPos = 0;
audio.addEventListener('play', () => { if (ms) ms.playbackState = 'playing'; emit('state'); });
audio.addEventListener('playing', () => { errorStreak = 0; });
audio.addEventListener('pause', () => { if (ms) ms.playbackState = 'paused'; emit('state'); persistSoon(); });
audio.addEventListener('timeupdate', () => {
  if (!loadedId) return;
  emit('time');
  const now = Date.now();
  if (now - lastPos > 1000) { lastPos = now; updatePosition(); }
  if (now - lastPersist > 5000) { lastPersist = now; persistNow(); }
});
audio.addEventListener('loadedmetadata', () => {
  if (!loadedId) return;
  const t = lib.byId.get(loadedId), d = audio.duration;
  if (t && isFinite(d) && d > 0 && Math.abs((t.duration || 0) - d) > 1.5) { t.duration = d; saveTrack(t); }
  emit('time');
  updatePosition();
});
audio.addEventListener('ended', () => {
  if (!loadedId) return;
  const t = player.track;
  if (t) { t.playCount = (t.playCount || 0) + 1; t.lastPlayed = Date.now(); saveTrack(t); }
  if (settings.repeat === 'one') { audio.currentTime = 0; player.play(); }
  else player.next(true);
});
audio.addEventListener('error', () => {
  if (!loadedId) return;
  emit('error');
  errorStreak++;
  if (errorStreak < player.queue.length) setTimeout(() => player.next(true), 1200);
});
