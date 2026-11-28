// Music library: IndexedDB storage, importing, and browse queries.
import { readTags } from './id3.js';

const DB_NAME = 'retrowheel';
const DB_VER = 1;
let dbp = null;

function openDB() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = t => new Promise((res, rej) => {
  t.oncomplete = () => res();
  t.onerror = () => rej(t.error);
  t.onabort = () => rej(t.error || new Error('Transaction aborted'));
});
async function tx(stores, fn) {
  const db = await openDB();
  const t = db.transaction(stores, 'readwrite');
  fn(t);
  await done(t);
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---- In-memory state ----------------------------------------------------
export const lib = { tracks: [], byId: new Map(), playlists: new Map(), version: 0 };
const subs = new Set();
const memo = new Map();
export const onLibChange = fn => subs.add(fn);
function changed() { lib.version++; memo.clear(); subs.forEach(f => f()); }
function cached(k, fn) { if (!memo.has(k)) memo.set(k, fn()); return memo.get(k); }

export async function loadLibrary() {
  const db = await openDB();
  const t = db.transaction(['tracks', 'playlists']);
  const [tracks, pls] = await Promise.all([req(t.objectStore('tracks').getAll()), req(t.objectStore('playlists').getAll())]);
  lib.tracks = tracks;
  lib.byId = new Map(tracks.map(x => [x.id, x]));
  lib.playlists = new Map(pls.map(p => [p.id, p]));
  if (!lib.playlists.has('otg')) {
    const otg = { id: 'otg', name: 'On-The-Go', tracks: [], created: 0 };
    lib.playlists.set('otg', otg);
    await savePlaylist(otg, false);
  }
  changed();
}

export async function getFile(id) {
  const db = await openDB();
  return req(db.transaction('files').objectStore('files').get(id));
}

export function saveTrack(track) {
  return tx(['tracks'], t => t.objectStore('tracks').put(track)).catch(e => console.warn(e));
}

// ---- Importing ----------------------------------------------------------
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i;
const MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm' };
export const isAudio = f => AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/');

function probeDuration(blob) {
  return new Promise(res => {
    const a = document.createElement('audio');
    const u = URL.createObjectURL(blob);
    let fin = false;
    const end = v => { if (fin) return; fin = true; URL.revokeObjectURL(u); a.removeAttribute('src'); res(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => end(isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => end(0);
    setTimeout(() => end(0), 4000);
    a.src = u;
  });
}

// Collect files from a drop, walking into folders.
export async function filesFromDataTransfer(dt) {
  const entries = [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) return [...(dt.files || [])];
  const out = [];
  const walk = async e => {
    if (e.isFile) out.push(await new Promise((res, rej) => e.file(res, rej)));
    else if (e.isDirectory) {
      const r = e.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => r.readEntries(res, rej));
        for (const c of batch) await walk(c);
      } while (batch.length);
    }
  };
  for (const e of entries) { try { await walk(e); } catch (err) { console.warn(err); } }
  return out;
}

export async function importFiles(files, onProgress) {
  files = files.filter(isAudio);
  const existing = new Set(lib.tracks.map(t => t.srcKey));
  const res = { added: 0, skipped: 0, failed: 0, quota: false, total: files.length };
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress?.(i, files.length, f.name);
    const key = f.name + '|' + f.size;
    if (existing.has(key)) { res.skipped++; continue; }
    try {
      const ext = (f.name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
      const isMp3 = ext === 'mp3' || f.type === 'audio/mpeg';
      const tags = isMp3 ? await readTags(f).catch(() => ({})) : {};
      const duration = tags.duration || await probeDuration(f);
      const base = f.name.replace(/\.[^.]+$/, '');
      let title = tags.title, artist = tags.artist;
      if (!title) {
        const m = base.match(/^(.+?)\s+-\s+(.+)$/);
        if (m && !artist) { artist = m[1].trim(); title = m[2].trim(); }
        else title = base.replace(/^\d{1,3}[\s.\-_]+/, '') || base;
      }
      const type = f.type || MIME[ext] || 'audio/mpeg';
      const track = {
        id: uid(), title, artist: artist || '', albumArtist: tags.albumArtist || '',
        album: tags.album || '', genre: tags.genre || '', year: tags.year || '',
        trackNo: parseInt(tags.track) || 0, discNo: parseInt(tags.disc) || 0,
        duration, art: tags.art || null, size: f.size, type, srcKey: key,
        addedAt: Date.now() + i, playCount: 0, lastPlayed: 0,
      };
      const blob = f.slice(0, f.size, type);
      await tx(['tracks', 'files'], t => {
        t.objectStore('files').put(blob, track.id);
        t.objectStore('tracks').put(track);
      });
      lib.tracks.push(track);
      lib.byId.set(track.id, track);
      existing.add(key);
      res.added++;
    } catch (e) {
      console.warn('Import failed', f.name, e);
      if (e && e.name === 'QuotaExceededError') { res.quota = true; break; }
      res.failed++;
    }
  }
  onProgress?.(files.length, files.length, '');
  changed();
  return res;
}

// ---- Deleting -----------------------------------------------------------
export async function deleteTracks(ids) {
  const set = new Set(ids);
  await tx(['tracks', 'files', 'playlists'], t => {
    for (const id of ids) { t.objectStore('tracks').delete(id); t.objectStore('files').delete(id); }
    for (const p of lib.playlists.values()) {
      if (p.tracks.some(x => set.has(x))) { p.tracks = p.tracks.filter(x => !set.has(x)); t.objectStore('playlists').put(p); }
    }
  });
  lib.tracks = lib.tracks.filter(t => !set.has(t.id));
  for (const id of ids) { lib.byId.delete(id); revokeArt(id); }
  changed();
}

export async function eraseAll() {
  await tx(['tracks', 'files', 'playlists'], t => {
    t.objectStore('tracks').clear();
    t.objectStore('files').clear();
    for (const p of lib.playlists.values()) { p.tracks = []; t.objectStore('playlists').put(p); }
  });
  for (const t of lib.tracks) revokeArt(t.id);
  lib.tracks = [];
  lib.byId = new Map();
  changed();
}

// ---- Playlists ----------------------------------------------------------
export async function savePlaylist(p, notify = true) {
  lib.playlists.set(p.id, p);
  await tx(['playlists'], t => t.objectStore('playlists').put(p)).catch(e => console.warn(e));
  if (notify) changed();
}
export function createPlaylist(name, tracks = []) {
  const p = { id: 'pl-' + uid(), name, tracks: [...tracks], created: Date.now() };
  savePlaylist(p);
  return p;
}
export async function deletePlaylist(id) {
  lib.playlists.delete(id);
  await tx(['playlists'], t => t.objectStore('playlists').delete(id)).catch(e => console.warn(e));
  changed();
}
export const userPlaylists = () => [...lib.playlists.values()].filter(p => p.id !== 'otg').sort((a, b) => cmp(a.name, b.name));

// ---- Queries ------------------------------------------------------------
const sortKey = s => (s || '').replace(/^the\s+/i, '');
export const cmp = (a, b) => sortKey(a).localeCompare(sortKey(b), undefined, { sensitivity: 'base', numeric: true });
const trackOrder = (a, b) => (a.discNo || 1) - (b.discNo || 1) || (a.trackNo || 999) - (b.trackNo || 999) || cmp(a.title, b.title);
const artistName = t => t.artist || 'Unknown Artist';

export const allSongs = () => cached('songs', () => [...lib.tracks].sort((a, b) => cmp(a.title, b.title)));
export const artists = () => cached('artists', () => [...new Set(lib.tracks.map(artistName))].sort(cmp));
export const genres = () => cached('genres', () => [...new Set(lib.tracks.map(t => t.genre || 'Unknown Genre'))].sort(cmp));

export function albums() {
  return cached('albums', () => {
    const m = new Map();
    for (const t of lib.tracks) {
      const name = t.album || 'Unknown Album';
      const artist = t.albumArtist || artistName(t);
      const key = (name + '\u0001' + (t.album ? artist : '')).toLowerCase();
      let a = m.get(key);
      if (!a) { a = { key, name, artist, tracks: [] }; m.set(key, a); }
      a.tracks.push(t);
    }
    const list = [...m.values()];
    for (const a of list) {
      a.tracks.sort(trackOrder);
      if (!a.tracks[0].albumArtist && new Set(a.tracks.map(artistName)).size > 1) a.artist = 'Various Artists';
    }
    return list.sort((x, y) => cmp(x.name, y.name));
  });
}
export const albumByKey = key => albums().find(a => a.key === key) || null;
export const albumsByArtist = name => albums().filter(a => a.tracks.some(t => artistName(t) === name || t.albumArtist === name));
export function songsByArtist(name) {
  const order = new Map(albums().map((a, i) => [a.key, i]));
  return albums().filter(a => a.tracks.some(t => artistName(t) === name))
    .sort((x, y) => order.get(x.key) - order.get(y.key))
    .flatMap(a => a.tracks.filter(t => artistName(t) === name));
}
export const songsInGenre = g => allSongs().filter(t => (t.genre || 'Unknown Genre') === g);

export function stats() {
  return {
    songs: lib.tracks.length, albums: albums().length, artists: artists().length,
    bytes: lib.tracks.reduce((s, t) => s + (t.size || 0), 0),
  };
}

// ---- Artwork ------------------------------------------------------------
const artUrls = new Map();
export function artUrl(track) {
  if (!track || !track.art) return null;
  let u = artUrls.get(track.id);
  if (!u) { u = URL.createObjectURL(track.art); artUrls.set(track.id, u); }
  return u;
}
function revokeArt(id) { const u = artUrls.get(id); if (u) { URL.revokeObjectURL(u); artUrls.delete(id); } }
export const albumArtUrl = album => { const t = album.tracks.find(x => x.art); return t ? artUrl(t) : null; };
