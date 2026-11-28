// Non-list screens: Now Playing, Cover Flow, Clock, Orbit game, text entry, info pages.
import { player, onPlayer } from './player.js';
import { artUrl, albumArtUrl } from './library.js';
import { settings } from './settings.js';
import { $, nav, toast, esc, fmt, clamp, artHTML, ICONS } from './ui.js';
import { click } from './sound.js';

const marquee = (box, span) => {
  span.classList.remove('mq');
  requestAnimationFrame(() => {
    const over = span.scrollWidth - box.clientWidth;
    if (over > 2) {
      span.style.setProperty('--dist', over + 'px');
      span.style.setProperty('--dur', (3 + over / 22).toFixed(1) + 's');
      span.classList.add('mq');
    }
  });
};

// ---- Now Playing ------------------------------------------------------------
export class NowPlayingView {
  constructor() { this.title = 'Now Playing'; this.isNowPlaying = true; this.mode = 'normal'; }
  mount(el) {
    el.innerHTML = `<div class="np">
      <div class="np-top"><span class="np-count"></span><span class="np-flags"></span></div>
      <div class="np-main"><div class="np-art"></div>
        <div class="np-info"><div class="np-t"><span></span></div><div class="np-a"></div><div class="np-al"></div></div></div>
      <div class="np-bottom">
        <div class="np-prog"><div class="np-bar"><i class="np-fill"></i><i class="np-knob"></i></div>
          <div class="np-times"><span class="np-el">0:00</span><span class="np-rem">-0:00</span></div></div>
        <div class="np-volume">${ICONS.speakerLow}<div class="np-vbar"><i></i></div>${ICONS.speaker}</div>
        <div class="np-volmsg">Use your device's volume buttons</div>
      </div></div>`;
    this.root = el.firstChild;
    this.q = s => el.querySelector(s);
    this.off = onPlayer(t => {
      if (t === 'track' || t === 'queue') this.renderTrack();
      if (t === 'volume') this.renderVol();
      this.renderTime();
    });
    this.renderTrack(); this.renderTime(); this.renderVol();
  }
  unmount() { this.off?.(); clearTimeout(this.modeT); }
  renderTrack() {
    const t = player.track;
    this.q('.np-count').textContent = t ? `${player.index + 1} of ${player.queue.length}` : '';
    this.q('.np-flags').innerHTML = (settings.shuffle ? ICONS.shuffle : '')
      + (settings.repeat !== 'off' ? ICONS.repeat + (settings.repeat === 'one' ? '<b>1</b>' : '') : '');
    this.q('.np-art').innerHTML = artHTML(t ? artUrl(t) : null, t ? (t.album || t.title) : '');
    const span = this.q('.np-t span');
    span.textContent = t ? t.title || 'Untitled' : 'Nothing playing';
    this.q('.np-a').textContent = t ? t.artist || 'Unknown Artist' : 'Pick a song from Music';
    this.q('.np-al').textContent = t ? t.album || '' : '';
    marquee(this.q('.np-t'), span);
  }
  renderTime() {
    const d = player.duration, c = player.time;
    const pct = d ? clamp((c / d) * 100, 0, 100) : 0;
    this.q('.np-fill').style.width = pct + '%';
    this.q('.np-knob').style.left = pct + '%';
    this.q('.np-el').textContent = fmt(c);
    this.q('.np-rem').textContent = '-' + fmt(Math.max(0, d - c));
  }
  renderVol() { this.q('.np-vbar i').style.width = settings.volume * 100 + '%'; }
  setMode(m) {
    this.mode = m;
    const can = player.volumeControllable();
    this.root.classList.toggle('vol', m === 'volume' && can);
    this.root.classList.toggle('volmsg', m === 'volume' && !can);
    this.root.classList.toggle('scrub', m === 'scrub');
  }
  bump(m) {
    this.setMode(m);
    clearTimeout(this.modeT);
    this.modeT = setTimeout(() => this.setMode('normal'), m === 'scrub' ? 4000 : 1600);
  }
  scroll(d) {
    if (this.mode === 'scrub') { player.seekBy(d * 5); this.bump('scrub'); return; }
    if (player.volumeControllable()) player.setVolume(settings.volume + d * 0.04);
    this.bump('volume');
  }
  select() { if (this.mode === 'scrub') this.setMode('normal'); else if (player.track) this.bump('scrub'); }
  tapAt(e) {
    const bar = e.target.closest('.np-bar');
    if (!bar || !player.duration) return;
    const r = bar.getBoundingClientRect();
    player.seek(clamp((e.clientX - r.left) / r.width, 0, 1) * player.duration);
  }
}

// ---- Cover Flow engine (used on screen and in landscape) -------------------------
export function createCoverFlow(container, size) {
  container.classList.add('cf');
  container.innerHTML = '<div class="cf-stage"></div><div class="cf-cap"><b></b><span></span></div>';
  const stage = container.firstChild;
  const capB = container.querySelector('.cf-cap b'), capS = container.querySelector('.cf-cap span');
  let albums = [], nodes = [], idx = 0;

  function layout() {
    nodes.forEach((n, k) => {
      const d = k - idx, ad = Math.abs(d), s = Math.sign(d);
      n.style.visibility = ad > 6 ? 'hidden' : '';
      n.style.zIndex = String(100 - ad);
      n.style.transform = d === 0
        ? `perspective(${size * 4}px) translateZ(${size * 0.28}px)`
        : `perspective(${size * 4}px) translateX(${s * (size * 0.62 + (ad - 1) * size * 0.22)}px) rotateY(${-s * 70}deg)`;
      n.classList.toggle('cur', d === 0);
    });
    const a = albums[idx];
    capB.textContent = a ? a.name : 'No Albums';
    capS.textContent = a ? a.artist : 'Add some music first';
  }
  const api = {
    get index() { return idx; },
    get albums() { return albums; },
    setSize(s) { size = s; container.style.setProperty('--cf', s + 'px'); layout(); },
    set(list) {
      const curKey = albums[idx]?.key;
      albums = list;
      stage.innerHTML = list.map((a, k) => `<div class="cf-item" data-k="${k}">${artHTML(albumArtUrl(a), a.name)}</div>`).join('');
      nodes = [...stage.children];
      const ni = list.findIndex(a => a.key === curKey);
      idx = ni >= 0 ? ni : clamp(idx, 0, Math.max(0, list.length - 1));
      layout();
    },
    go(i) {
      i = clamp(i, 0, Math.max(0, albums.length - 1));
      if (i === idx) return false;
      idx = i; layout(); return true;
    },
  };
  api.setSize(size);
  return api;
}

export class CoverFlowView {
  constructor({ albums, onSelect }) { this.title = 'Cover Flow'; this.getAlbums = albums; this.onSelect = onSelect; }
  mount(el) {
    const c = document.createElement('div');
    el.appendChild(c);
    this.cf = createCoverFlow(c, 104);
    this.refresh();
  }
  refresh() { this.cf?.set(this.getAlbums()); }
  scroll(d) { this.cf.go(this.cf.index + d); }
  select() { const a = this.cf.albums[this.cf.index]; if (a) this.onSelect(a); }
  tapAt(e) {
    const it = e.target.closest('.cf-item');
    if (!it) return;
    const k = +it.dataset.k;
    if (k === this.cf.index) this.select(); else this.cf.go(k);
  }
}

// ---- Clock --------------------------------------------------------------------
export class ClockView {
  constructor() { this.title = 'Clock'; }
  mount(el) {
    el.innerHTML = '<div class="clock"><div class="clock-face"></div><div class="clock-time"></div><div class="clock-date"></div></div>';
    this.q = s => el.querySelector(s);
    this.tick();
  }
  shown() { this.tick(); clearInterval(this.t); this.t = setInterval(() => this.tick(), 1000); }
  hidden() { clearInterval(this.t); }
  unmount() { clearInterval(this.t); }
  tick() {
    const d = new Date();
    const h = d.getHours() % 12, m = d.getMinutes(), s = d.getSeconds();
    const hand = (deg, len, w, cls) => `<line class="${cls}" x1="50" y1="50" x2="${50 + len * Math.sin(deg * Math.PI / 180)}" y2="${50 - len * Math.cos(deg * Math.PI / 180)}" stroke-width="${w}" stroke-linecap="round"/>`;
    let ticks = '';
    for (let i = 0; i < 12; i++) {
      const a = i * 30 * Math.PI / 180;
      ticks += `<line x1="${50 + 40 * Math.sin(a)}" y1="${50 - 40 * Math.cos(a)}" x2="${50 + 45 * Math.sin(a)}" y2="${50 - 45 * Math.cos(a)}" stroke-width="${i % 3 ? 1.5 : 3}"/>`;
    }
    this.q('.clock-face').innerHTML = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" class="cf-bg"/><g class="tk">${ticks}</g>`
      + hand((h + m / 60) * 30, 24, 4.5, 'hh') + hand((m + s / 60) * 6, 35, 3, 'mh') + hand(s * 6, 38, 1.2, 'sh')
      + '<circle cx="50" cy="50" r="2.6" class="dot"/></svg>';
    this.q('.clock-time').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    this.q('.clock-date').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  }
}

// ---- Orbit: an original wheel game ---------------------------------------------
// Keep the ball inside the ring by turning the wheel to move your paddle.
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export class GameView {
  constructor() {
    this.title = 'Orbit';
    this.R = 86;
    this.best = +localStorage.getItem('rw.orbit.best') || 0;
    this.state = 'ready';
    this.keyDir = 0;
    this.reset();
  }
  reset() { this.score = 0; this.lives = 3; this.paddle = -Math.PI / 2; this.newBall(); }
  newBall() {
    const a = Math.random() * Math.PI * 2;
    this.speed = 62;
    this.bx = 0; this.by = 0;
    this.vx = Math.cos(a) * this.speed; this.vy = Math.sin(a) * this.speed;
    this.wait = 0.9; this.missing = false;
  }
  get half() { return Math.max(0.24, 0.46 - this.score * 0.007); }
  mount(el) {
    el.innerHTML = '<canvas class="game" width="600" height="408"></canvas>';
    this.cv = el.firstChild;
    this.g = this.cv.getContext('2d');
    this.g.scale(2, 2);
  }
  colors() {
    const cs = getComputedStyle($('#screen'));
    const v = n => cs.getPropertyValue(n).trim();
    this.c = { bg: v('--scr-bg'), fg: v('--scr-fg'), line: v('--line'), accent: v('--accent'), muted: v('--muted') };
  }
  shown() {
    this.colors();
    this.last = performance.now();
    const f = t => {
      this.raf = requestAnimationFrame(f);
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      this.step(dt);
      this.draw();
    };
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(f);
  }
  hidden() { cancelAnimationFrame(this.raf); if (this.state === 'play') this.state = 'paused'; }
  unmount() { this.hidden(); }

  step(dt) {
    if (this.keyDir) this.paddle += this.keyDir * dt * 4.2;
    if (this.flash > 0) this.flash -= dt;
    if (this.state !== 'play') return;
    if (this.wait > 0) { this.wait -= dt; return; }
    this.bx += this.vx * dt; this.by += this.vy * dt;
    const r = Math.hypot(this.bx, this.by), R = this.R - 6;
    if (!this.missing && r >= R && this.bx * this.vx + this.by * this.vy > 0) {
      const diff = angDiff(Math.atan2(this.by, this.bx), this.paddle);
      if (Math.abs(diff) <= this.half + 0.05) {
        const nx = this.bx / r, ny = this.by / r;
        const dot = this.vx * nx + this.vy * ny;
        let vx = this.vx - 2 * dot * nx, vy = this.vy - 2 * dot * ny;
        const rot = diff * 0.9 + (Math.random() - 0.5) * 0.3;
        [vx, vy] = [vx * Math.cos(rot) - vy * Math.sin(rot), vx * Math.sin(rot) + vy * Math.cos(rot)];
        this.speed = Math.min(this.speed * 1.06, 240);
        const m = Math.hypot(vx, vy) || 1;
        vx = (vx / m) * this.speed; vy = (vy / m) * this.speed;
        if (vx * nx + vy * ny > -this.speed * 0.35) {
          const a = Math.atan2(-ny, -nx) + (Math.random() - 0.5) * 1.2;
          vx = Math.cos(a) * this.speed; vy = Math.sin(a) * this.speed;
        }
        this.vx = vx; this.vy = vy;
        this.bx = nx * (R - 0.5); this.by = ny * (R - 0.5);
        this.score++;
        this.flash = 0.15;
        click(2);
      } else this.missing = true;
    }
    if (r > this.R + 16) {
      this.lives--;
      if (this.lives <= 0) {
        this.state = 'over';
        if (this.score > this.best) { this.best = this.score; localStorage.setItem('rw.orbit.best', String(this.best)); }
      } else this.newBall();
    }
  }
  draw() {
    const g = this.g, c = this.c, cx = 150, cy = 104;
    g.fillStyle = c.bg; g.fillRect(0, 0, 300, 204);
    g.strokeStyle = c.line; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, this.R, 0, Math.PI * 2); g.stroke();
    g.fillStyle = c.line; g.beginPath(); g.arc(cx, cy, 2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = this.flash > 0 ? c.fg : c.accent; g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.arc(cx, cy, this.R, this.paddle - this.half, this.paddle + this.half); g.stroke();
    if (this.state === 'play' || this.state === 'paused') {
      g.fillStyle = c.fg; g.beginPath(); g.arc(cx + this.bx, cy + this.by, 4.5, 0, Math.PI * 2); g.fill();
    }
    g.font = '700 12px "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'left'; g.fillStyle = c.fg; g.fillText(String(this.score), 8, 17);
    g.textAlign = 'right'; g.fillText('●'.repeat(Math.max(0, this.lives)), 292, 17);
    g.fillStyle = c.muted; g.font = '600 10px "Helvetica Neue", Arial, sans-serif';
    g.fillText('Best ' + this.best, 292, 198);
    const msg = (a, b) => {
      g.textAlign = 'center'; g.fillStyle = c.fg; g.font = '800 17px "Helvetica Neue", Arial, sans-serif';
      g.fillText(a, cx, cy - 4);
      g.font = '600 10.5px "Helvetica Neue", Arial, sans-serif'; g.fillStyle = c.muted;
      b.forEach((line, i) => g.fillText(line, cx, cy + 14 + i * 13));
    };
    if (this.state === 'ready') msg('ORBIT', ['Turn the wheel to move', 'Press center to start']);
    else if (this.state === 'paused') msg('Paused', ['Press center to resume']);
    else if (this.state === 'over') msg('Game Over', [`Score ${this.score}`, 'Press center to play again']);
  }
  select() {
    if (this.state === 'over') { this.reset(); this.state = 'play'; }
    else this.state = this.state === 'play' ? 'paused' : 'play';
  }
  rotate(d) { if (this.state !== 'over') this.paddle += d; }
  scroll(d, src) { if (src !== 'touch') this.paddle += d * 0.26; }
  tapAt() { this.select(); }
  key(e) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { this.keyDir = e.key === 'ArrowLeft' ? -1 : 1; return true; }
    return false;
  }
  keyup(e) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') this.keyDir = 0; }
}

// ---- Text entry: wheel letter picker plus real keyboard ------------------------------
const PICK = ['OK', '⌫', '␣', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', ...".,-'&!?()#"];

export class TextInputView {
  constructor({ title, initial = '', onDone }) {
    this.title = title; this.initial = initial; this.onDone = onDone; this.i = 3;
  }
  mount(el) {
    el.innerHTML = `<div class="ti"><input class="ti-in" type="text" maxlength="60" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done">
      <div class="ti-strip"></div>
      <div class="ti-help">Turn to pick a letter · Center adds it<br>⏮ delete · ⏯ done · MENU cancel</div></div>`;
    this.inp = el.querySelector('input');
    this.inp.value = this.initial;
    this.strip = el.querySelector('.ti-strip');
    this.inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.done(); }
      else if (e.key === 'Escape') { e.stopPropagation(); this.inp.blur(); nav.pop(); }
    });
    this.renderStrip();
  }
  shown() { if (matchMedia('(pointer: fine)').matches) setTimeout(() => this.inp.focus({ preventScroll: true }), 330); }
  hidden() { this.inp.blur(); }
  renderStrip() {
    let html = '';
    for (let k = -4; k <= 4; k++) {
      const c = PICK[(this.i + k + PICK.length) % PICK.length];
      html += `<span class="${k === 0 ? 'sel' : ''}${c.length > 1 ? ' w' : ''}">${esc(c)}</span>`;
    }
    this.strip.innerHTML = html;
  }
  scroll(d) { this.i = (this.i + d + PICK.length) % PICK.length; this.renderStrip(); }
  select() {
    const c = PICK[this.i];
    if (c === 'OK') return this.done();
    if (c === '⌫') return this.back();
    const v = this.inp.value;
    const ch = c === '␣' ? ' ' : c;
    // Smart caps: capital at the start of each word, lowercase after.
    this.inp.value = v + (/[A-Za-z]$/.test(v) && /[A-Z]/.test(ch) ? ch.toLowerCase() : ch);
  }
  back() { this.inp.value = this.inp.value.slice(0, -1); }
  prev() { this.back(); return true; }
  next() { this.inp.value += ' '; return true; }
  play() { this.done(); return true; }
  done() {
    const v = this.inp.value.trim();
    if (!v) { toast('Type something first'); return; }
    this.inp.blur();
    this.onDone(v);
  }
  tapAt(e) { if (e.target !== this.inp) this.inp.focus(); }
}

// ---- Info page --------------------------------------------------------------------
export class InfoView {
  constructor(title, html) { this.title = title; this.html = html; }
  mount(el) { el.innerHTML = `<div class="info">${this.html}</div>`; this.box = el.firstChild; }
  scroll(d) { this.box.scrollTop += d * 24; }
}
