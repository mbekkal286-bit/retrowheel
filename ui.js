// Shared UI: navigation stack, list screens, toasts, icons, look & feel.
import { settings } from './settings.js';

export const $ = (s, r = document) => r.querySelector(s);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
export function fmt(t) {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
export function bytes(n) {
  if (!n) return '0 MB';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return (n / Math.pow(1024, i)).toFixed(i >= 3 ? 1 : 0) + ' ' + u[i];
}
export function hue(s) { let h = 7; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; }
export function artHTML(url, name, cls = '') {
  return url
    ? `<div class="art ${cls}"><img src="${url}" alt="" draggable="false"></div>`
    : `<div class="art ph ${cls}" style="--h:${hue(name)}"><span>♪</span></div>`;
}

// Hooks filled in by app.js (avoids circular imports).
export const actions = {};

export const ICONS = {
  play: '<svg viewBox="0 0 12 12" class="ic"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 12 12" class="ic"><path d="M2.5 1.5h2.6v9H2.5zM6.9 1.5h2.6v9H6.9z" fill="currentColor"/></svg>',
  speaker: '<svg viewBox="0 0 16 12" class="ic spk"><path d="M1 4h3l4-3v10L4 8H1z" fill="currentColor"/><path d="M10.3 3.6a3.4 3.4 0 0 1 0 4.8M12.4 1.6a6.2 6.2 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  speakerLow: '<svg viewBox="0 0 16 12" class="ic spk"><path d="M1 4h3l4-3v10L4 8H1z" fill="currentColor"/></svg>',
  shuffle: '<svg viewBox="0 0 16 12" class="ic"><path d="M1 3h3l6 6h2.5M1 9h3l6-6h2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M12 .8l3 2.2-3 2.2zM12 6.8l3 2.2-3 2.2z" fill="currentColor"/></svg>',
  repeat: '<svg viewBox="0 0 16 12" class="ic"><path d="M3 7V4.5A1.5 1.5 0 0 1 4.5 3H12M13 5v2.5A1.5 1.5 0 0 1 11.5 9H4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M11 .8l3 2.2-3 2.2zM5 6.8L2 9l3 2.2z" fill="currentColor"/></svg>',
  sync: '<svg viewBox="0 0 48 48"><path d="M24 6a18 18 0 0 1 17.3 13M24 42A18 18 0 0 1 6.7 29" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M42 9v11H31zM6 39V28h11z" fill="currentColor"/></svg>',
};

export function batteryHTML(level = 1, charging = false) {
  const w = Math.max(1.2, 15 * level).toFixed(1);
  const low = level <= 0.2 && !charging;
  return `<svg viewBox="0 0 24 12" class="batt"><defs><linearGradient id="bgr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a6ec84"/><stop offset=".5" stop-color="#4db82b"/><stop offset="1" stop-color="#76d84d"/></linearGradient></defs>`
    + `<rect x="1" y="1.5" width="19" height="9" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.1"/>`
    + `<rect x="20.4" y="4" width="2.2" height="4" rx=".6" fill="currentColor"/>`
    + `<rect class="lvl${low ? ' low' : ''}" x="3" y="3.5" width="${w}" height="5" rx=".5"/>`
    + (charging ? '<path d="M12.2 2L8.4 6.5h2.8L9.8 10l3.9-4.6h-2.8z" fill="#fff" stroke="#333" stroke-width=".4"/>' : '')
    + '</svg>';
}

// ---- Look -----------------------------------------------------------------
export function applyLook() {
  const b = document.body;
  [...b.classList].filter(c => c.startsWith('skin-')).forEach(c => b.classList.remove(c));
  b.classList.add('skin-' + settings.skin);
  const s = $('#screen');
  s.classList.remove('theme-color', 'theme-mono', 'theme-dark');
  s.classList.add('theme-' + settings.screen);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = getComputedStyle(b).getPropertyValue('--body-solid').trim() || '#16181b';
}

// ---- Toast / sync overlay -----------------------------------------------
let toastT;
export function toast(msg, ms = 1700) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), ms);
}

export function showSync(i, n, name) {
  const el = $('#sync');
  if (!el.firstChild) {
    el.innerHTML = `<div class="sync-icon">${ICONS.sync}</div><b>Syncing…</b><div class="sync-n"></div>`
      + '<div class="sync-bar"><i></i></div><small></small><em>Keep this page open.</em>';
  }
  el.classList.add('on');
  el.querySelector('.sync-n').textContent = `${Math.min(i + 1, n)} of ${n}`;
  el.querySelector('.sync-bar i').style.width = (n ? (i / n) * 100 : 0) + '%';
  el.querySelector('small').textContent = name || '';
}
export function hideSync() { $('#sync').classList.remove('on'); }

// ---- Navigation stack -----------------------------------------------------
export const nav = {
  stack: [],
  top() { return this.stack[this.stack.length - 1]; },
  push(v, animate = true) {
    const prev = this.top();
    const el = document.createElement('div');
    el.className = 'view';
    v.el = el;
    $('#viewport').appendChild(el);
    v.mount(el);
    this.stack.push(v);
    if (prev) {
      prev.hidden?.();
      if (animate) { el.classList.add('right'); el.getBoundingClientRect(); el.classList.remove('right'); }
      prev.el.classList.add('left');
    }
    this.title();
    v.shown?.();
  },
  pop() {
    if (this.stack.length <= 1) return false;
    const v = this.stack.pop();
    const prev = this.top();
    v.hidden?.();
    v.el.classList.add('right');
    prev.el.classList.remove('left');
    prev.refresh?.();
    setTimeout(() => { v.unmount?.(); v.el.remove(); }, 320);
    this.title();
    prev.shown?.();
    return true;
  },
  // Pop n screens, animating only the last one.
  popMany(n) {
    n = Math.min(n, this.stack.length - 1);
    if (n <= 0) return;
    for (let k = 0; k < n - 1; k++) {
      const v = this.stack.splice(this.stack.length - 2, 1)[0];
      v.hidden?.(); v.unmount?.(); v.el.remove();
    }
    this.pop();
  },
  home() { this.popMany(this.stack.length - 1); },
  refreshAll() { for (const v of this.stack) v.refresh?.(); this.title(); },
  title() {
    const t = this.top()?.title;
    $('#tb-title').textContent = (typeof t === 'function' ? t() : t) || '';
  },
};

// ---- List screen ------------------------------------------------------------
const VISIBLE = 8;

export class ListView {
  constructor(o = {}) {
    this._title = o.title || '';
    this.items = o.items || (() => []);
    this.emptyText = o.emptyText || 'Nothing here yet.';
    this.sel = 0;
    this.first = 0;
    this.data = [];
  }
  get title() { return typeof this._title === 'function' ? this._title() : this._title; }

  mount(el) {
    el.innerHTML = '<div class="list"><div class="rows"></div><div class="sb"><i></i></div></div>';
    this.listEl = el.firstChild;
    this.rowsEl = this.listEl.firstChild;
    this.thumb = this.listEl.querySelector('.sb i');
    this.refresh();
  }
  refresh() {
    this.data = this.items() || [];
    this.sel = clamp(this.sel, 0, Math.max(0, this.data.length - 1));
    if (this.rowsEl) this.render();
  }
  right(it) {
    if (it.value !== undefined) {
      const v = typeof it.value === 'function' ? it.value() : it.value;
      return `<span class="val">${esc(v)}</span>${it.view ? '<i class="chev"></i>' : ''}`;
    }
    if (it.check) return '<span class="check">✓</span>';
    if (it.playing) return `<span class="now">${ICONS.speaker}</span>`;
    if (it.view || it.chevron) return '<i class="chev"></i>';
    return '';
  }
  render() {
    const n = this.data.length;
    if (this.sel < this.first) this.first = this.sel;
    if (this.sel >= this.first + VISIBLE) this.first = this.sel - VISIBLE + 1;
    this.first = clamp(this.first, 0, Math.max(0, n - VISIBLE));
    this.listEl.classList.toggle('scroll', n > VISIBLE);
    if (!n) { this.rowsEl.innerHTML = `<div class="empty">${this.emptyText}</div>`; return; }
    let html = '';
    for (let i = this.first; i < Math.min(n, this.first + VISIBLE); i++) {
      const it = this.data[i];
      html += `<div class="row${i === this.sel ? ' sel' : ''}${it.dim ? ' dim' : ''}" data-i="${i}">`
        + (it.art !== undefined ? artHTML(it.art, it.label, 'thumb') : '')
        + `<div class="label"><span>${esc(it.label)}</span></div>${this.right(it)}</div>`;
    }
    this.rowsEl.innerHTML = html;
    if (n > VISIBLE) {
      this.thumb.style.height = (VISIBLE / n) * 100 + '%';
      this.thumb.style.top = (this.first / n) * 100 + '%';
    }
    // Scroll long highlighted names, like the original.
    const lab = this.rowsEl.querySelector('.row.sel .label');
    if (lab) {
      const span = lab.firstChild;
      const over = span.scrollWidth - lab.clientWidth;
      if (over > 2) {
        span.style.setProperty('--dist', over + 'px');
        span.style.setProperty('--dur', (3 + over / 22).toFixed(1) + 's');
        span.classList.add('mq');
      }
    }
  }
  scroll(d) {
    const n = this.data.length;
    if (!n) return false;
    const ns = clamp(this.sel + d, 0, n - 1);
    if (ns === this.sel) return false;
    this.sel = ns;
    this.render();
    return true;
  }
  select() {
    const it = this.data[this.sel];
    if (!it) return;
    if (it.view) { nav.push(it.view()); return; }
    if (it.action) { const r = it.action(this); if (r !== false) this.refresh(); }
  }
  hold() {
    const it = this.data[this.sel];
    if (!it?.hold) return;
    it.hold(this);
    const row = this.rowsEl.querySelector('.row.sel');
    if (row) { row.classList.remove('flash'); row.getBoundingClientRect(); row.classList.add('flash'); }
  }
  tap(i) {
    if (!this.data[i]) return;
    this.sel = i;
    this.render();
    this.select();
  }
}
