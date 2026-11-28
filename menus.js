// Every menu in the app.
import { settings, saveSettings, resetSettings } from './settings.js';
import * as L from './library.js';
import { player, onPlayer, EQ_PRESETS } from './player.js';
import { nav, ListView, toast, actions, applyLook, bytes } from './ui.js';
import { canVibrate } from './sound.js';
import { NowPlayingView, CoverFlowView, ClockView, GameView, TextInputView } from './views.js';

export const VERSION = '1.0';
const EMPTY_MUSIC = 'No music yet.<br><br>Drag &amp; drop songs onto this page, or choose <b>Settings › Add Music</b>.';

export function goNowPlaying() {
  if (nav.top()?.isNowPlaying) return;
  nav.push(new NowPlayingView());
}

function addToOTG(t) {
  const p = L.lib.playlists.get('otg');
  p.tracks.push(t.id);
  L.savePlaylist(p, false);
  toast('Added to On-The-Go');
}

function songRows(tracks, { shuffleRow = true } = {}) {
  const ids = tracks.map(t => t.id);
  const cur = player.track?.id;
  const rows = tracks.map((t, i) => ({
    label: t.title || 'Untitled',
    playing: t.id === cur,
    action: () => { player.playQueue(ids, i); goNowPlaying(); return false; },
    hold: () => addToOTG(t),
  }));
  if (shuffleRow && tracks.length > 1) {
    rows.unshift({ label: 'Shuffle', action: () => { player.playQueue(ids, -1); goNowPlaying(); return false; } });
  }
  return rows;
}
const songsList = (title, get, opts) => new ListView({ title, items: () => songRows(get(), opts), emptyText: EMPTY_MUSIC });
const albumRows = list => list.map(a => ({ label: a.name, art: L.albumArtUrl(a), view: () => albumView(a.key) }));

function confirmView(title, label, fn) {
  return new ListView({
    title,
    items: () => [
      { label: 'Cancel', action: () => { nav.pop(); return false; } },
      { label, action: () => { fn(); return false; } },
    ],
  });
}

// Multi-select list of songs. Center toggles a check; the first row finishes.
class PickView extends ListView {
  constructor(title, getTracks, onDone, doneLabel = 'Done') {
    super({ title, emptyText: 'No songs to choose from.' });
    this.selected = new Set();
    this.items = () => {
      const ts = getTracks();
      if (!ts.length) return [];
      return [
        { label: `${doneLabel}${this.selected.size ? ` (${this.selected.size})` : ''}`, action: () => { onDone([...this.selected]); return false; } },
        ...ts.map(t => ({
          label: `${t.title || 'Untitled'}${t.artist ? ' · ' + t.artist : ''}`,
          check: this.selected.has(t.id),
          action: () => { if (!this.selected.delete(t.id)) this.selected.add(t.id); },
        })),
      ];
    };
  }
}

// Single choice with a ✓. With live=true, scrolling previews the option and
// MENU puts the old one back.
class ChoiceView extends ListView {
  constructor(title, opts, get, set, live = false) {
    super({ title });
    this.opts = opts; this.set = set; this.live = live; this.orig = get();
    this.sel = Math.max(0, opts.findIndex(o => o[0] === this.orig));
    this.items = () => opts.map(([v, l]) => ({
      label: l, check: v === this.orig,
      action: () => { this.committed = true; set(v, false); nav.pop(); return false; },
    }));
  }
  scroll(d) {
    const moved = super.scroll(d);
    if (moved && this.live) this.set(this.opts[this.sel][0], true);
    return moved;
  }
  menu() { if (this.live && !this.committed) this.set(this.orig, true); return false; }
}

// ---- Main menu with the album-art preview on the right -------------------------------
class MainMenuView extends ListView {
  mount(el) {
    super.mount(el);
    this.pv = document.createElement('div');
    this.pv.className = 'preview';
    this.pv.innerHTML = '<img alt=""><img alt="">';
    el.appendChild(this.pv);
    this.flip = 0;
    onPlayer(t => { if (t === 'track' && nav.top() === this) this.updatePreview(); });
  }
  shown() {
    this.updatePreview();
    clearInterval(this.pt);
    this.pt = setInterval(() => this.updatePreview(true), 7000);
  }
  hidden() { clearInterval(this.pt); }
  refresh() { super.refresh(); if (this.pv) this.updatePreview(); }
  updatePreview(rotate = false) {
    let url = player.track ? L.artUrl(player.track) : null;
    if (!url) {
      const withArt = L.albums().filter(a => L.albumArtUrl(a));
      if (withArt.length) {
        const cur = this.pv.children[this.flip].getAttribute('src');
        if (!rotate && cur && withArt.some(a => L.albumArtUrl(a) === cur)) url = cur;
        else url = L.albumArtUrl(withArt[Math.floor(Math.random() * withArt.length)]);
      }
    }
    this.el.classList.toggle('split', !!url);
    if (!url) return;
    const imgs = this.pv.children;
    if (imgs[this.flip].getAttribute('src') === url && imgs[this.flip].classList.contains('on')) return;
    imgs[this.flip].classList.remove('on');
    this.flip ^= 1;
    imgs[this.flip].src = url;
    imgs[this.flip].classList.add('on');
  }
}

export function mainMenu() {
  return new MainMenuView({
    title: 'Retrowheel',
    items: () => {
      const r = [];
      if (!L.lib.tracks.length) r.push({ label: 'Add Music…', action: () => { actions.pickFiles(); return false; } });
      r.push(
        { label: 'Music', view: musicMenu },
        { label: 'Cover Flow', view: coverFlow },
        { label: 'Extras', view: extrasMenu },
        { label: 'Settings', view: settingsMenu },
        { label: 'Shuffle Songs', action: () => {
          if (!L.lib.tracks.length) { toast('No songs yet'); return false; }
          player.playQueue(L.allSongs().map(t => t.id), -1); goNowPlaying(); return false;
        } },
      );
      if (player.hasQueue()) r.push({ label: 'Now Playing', chevron: true, action: () => { goNowPlaying(); return false; } });
      return r;
    },
  });
}

// ---- Music ----------------------------------------------------------------------
function musicMenu() {
  return new ListView({
    title: 'Music',
    items: () => [
      { label: 'Playlists', view: playlistsMenu },
      { label: 'Artists', view: artistsMenu },
      { label: 'Albums', view: albumsMenu },
      { label: 'Songs', view: () => songsList('Songs', L.allSongs) },
      { label: 'Genres', view: genresMenu },
      { label: 'Search', view: searchView },
    ],
  });
}

function artistsMenu() {
  return new ListView({ title: 'Artists', emptyText: EMPTY_MUSIC, items: () => L.artists().map(a => ({ label: a, view: () => artistView(a) })) });
}
function artistView(name) {
  return new ListView({
    title: name,
    items: () => [
      { label: 'All Songs', view: () => songsList(name, () => L.songsByArtist(name)) },
      ...albumRows(L.albumsByArtist(name)),
    ],
  });
}
function albumsMenu() { return new ListView({ title: 'Albums', emptyText: EMPTY_MUSIC, items: () => albumRows(L.albums()) }); }
function albumView(key) {
  return new ListView({
    title: () => L.albumByKey(key)?.name || 'Album',
    items: () => { const a = L.albumByKey(key); return a ? songRows(a.tracks) : []; },
  });
}
function genresMenu() {
  return new ListView({ title: 'Genres', emptyText: EMPTY_MUSIC, items: () => L.genres().map(g => ({ label: g, view: () => songsList(g, () => L.songsInGenre(g)) })) });
}
function coverFlow() { return new CoverFlowView({ albums: L.albums, onSelect: a => nav.push(albumView(a.key)) }); }

function searchView() { return new TextInputView({ title: 'Search', onDone: q => nav.push(searchResults(q)) }); }
function searchResults(q) {
  const s = q.toLowerCase();
  const has = x => (x || '').toLowerCase().includes(s);
  return new ListView({
    title: `“${q}”`,
    emptyText: 'No results.',
    items: () => [
      ...L.artists().filter(has).map(a => ({ label: a, value: 'Artist', view: () => artistView(a) })),
      ...L.albums().filter(a => has(a.name)).map(a => ({ label: a.name, value: 'Album', view: () => albumView(a.key) })),
      ...songRows(L.allSongs().filter(t => has(t.title) || has(t.artist) || has(t.album)), { shuffleRow: false }),
    ],
  });
}

// ---- Playlists ------------------------------------------------------------------
const tracksOf = p => p.tracks.map(id => L.lib.byId.get(id)).filter(Boolean);
const top = (list, key, n) => list.filter(t => t[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, n);

function playlistsMenu() {
  return new ListView({
    title: 'Playlists',
    items: () => [
      { label: 'On-The-Go', view: otgView },
      { label: 'Top 25 Most Played', view: () => songsList('Top 25 Most Played', () => top(L.lib.tracks, 'playCount', 25)) },
      { label: 'Recently Added', view: () => songsList('Recently Added', () => top(L.lib.tracks, 'addedAt', 50)) },
      { label: 'Recently Played', view: () => songsList('Recently Played', () => top(L.lib.tracks, 'lastPlayed', 25)) },
      ...L.userPlaylists().map(p => ({ label: p.name, view: () => playlistView(p.id) })),
      { label: 'New Playlist…', action: () => { newPlaylist(); return false; } },
    ],
  });
}

function newPlaylist() {
  nav.push(new TextInputView({
    title: 'New Playlist',
    onDone: name => {
      const p = L.createPlaylist(name);
      nav.pop();
      nav.push(playlistView(p.id));
      nav.push(addSongsView(p.id));
    },
  }));
}

function otgView() {
  return new ListView({
    title: 'On-The-Go',
    emptyText: 'Empty.<br><br>Press and hold the center button on any song to add it here.',
    items: () => {
      const p = L.lib.playlists.get('otg');
      const ts = tracksOf(p);
      if (!ts.length) return [];
      return [
        ...songRows(ts, { shuffleRow: false }),
        { label: 'Save Playlist', action: () => {
          const n = L.userPlaylists().filter(x => x.name.startsWith('On-The-Go')).length + 1;
          L.createPlaylist(`On-The-Go ${n}`, p.tracks);
          p.tracks = []; L.savePlaylist(p);
          toast(`Saved as “On-The-Go ${n}”`);
        } },
        { label: 'Clear Playlist', view: () => confirmView('Clear On-The-Go?', 'Clear Playlist', () => {
          p.tracks = []; L.savePlaylist(p); nav.pop();
        }) },
      ];
    },
  });
}

function playlistView(id) {
  return new ListView({
    title: () => L.lib.playlists.get(id)?.name || 'Playlist',
    items: () => {
      const p = L.lib.playlists.get(id);
      if (!p) return [];
      return [{ label: 'Edit Playlist', view: () => editPlaylistMenu(id) }, ...songRows(tracksOf(p))];
    },
  });
}

function addSongsView(id) {
  return new PickView('Add Songs', L.allSongs, ids => {
    const p = L.lib.playlists.get(id);
    const have = new Set(p.tracks);
    p.tracks.push(...ids.filter(x => !have.has(x)));
    L.savePlaylist(p);
    nav.pop();
    if (ids.length) toast(`${ids.length} song${ids.length > 1 ? 's' : ''} added`);
  });
}

function editPlaylistMenu(id) {
  const p = () => L.lib.playlists.get(id);
  return new ListView({
    title: 'Edit Playlist',
    items: () => [
      { label: 'Add Songs…', view: () => addSongsView(id) },
      { label: 'Remove Songs…', view: () => new PickView('Remove Songs', () => tracksOf(p()), ids => {
        const s = new Set(ids);
        p().tracks = p().tracks.filter(x => !s.has(x));
        L.savePlaylist(p());
        nav.pop();
      }) },
      { label: 'Rename…', view: () => new TextInputView({ title: 'Rename', initial: p()?.name || '', onDone: name => {
        p().name = name; L.savePlaylist(p()); nav.pop();
      } }) },
      { label: 'Delete Playlist', view: () => confirmView('Delete Playlist?', 'Delete', () => {
        L.deletePlaylist(id); nav.popMany(3); toast('Playlist deleted');
      }) },
    ],
  });
}

// ---- Extras -----------------------------------------------------------------------
let sleepAt = 0, sleepT = null;
const SLEEP = [[0, 'Off'], [15, '15 Minutes'], [30, '30 Minutes'], [45, '45 Minutes'], [60, '1 Hour'], [90, '90 Minutes']];
function setSleep(min) {
  clearTimeout(sleepT);
  sleepAt = min ? Date.now() + min * 60000 : 0;
  if (min) sleepT = setTimeout(() => { player.pause(); sleepAt = 0; toast('Sleep timer: music paused', 2500); }, min * 60000);
}
const sleepLabel = () => sleepAt ? `${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000))} min` : 'Off';

function extrasMenu() {
  return new ListView({
    title: 'Extras',
    items: () => [
      { label: 'Clock', view: () => new ClockView() },
      { label: 'Orbit', value: 'Game', view: () => new GameView() },
      { label: 'Sleep Timer', value: sleepLabel, view: () => new ChoiceView('Sleep Timer', SLEEP, () => {
        if (!sleepAt) return 0;
        const left = (sleepAt - Date.now()) / 60000;
        return (SLEEP.find(o => o[0] && Math.abs(o[0] - left) < 1) || [-1])[0];
      }, v => setSleep(v)) },
    ],
  });
}

// ---- Settings ---------------------------------------------------------------------
const SKINS = [['white', 'Classic White'], ['black', 'Black'], ['silver', 'Silver'], ['red', 'Black & Red'],
  ['blue', 'Blue'], ['pink', 'Pink'], ['green', 'Green'], ['gold', 'Gold']];
const SCREENS = [['color', 'Color'], ['mono', 'Mono LCD'], ['dark', 'Dark']];
const BACKLIGHT = [[0, 'Always On'], [5, '5 Seconds'], [10, '10 Seconds'], [30, '30 Seconds'], [60, '1 Minute']];
const REPEAT = [['off', 'Off'], ['one', 'One'], ['all', 'All']];
const CLICKER = [['speaker', 'Speaker'], ...(canVibrate ? [['vibrate', 'Vibrate'], ['both', 'Both']] : []), ['off', 'Off']];
const labelOf = (arr, v) => (arr.find(x => x[0] === v) || arr[0])[1];
const cycle = (arr, v) => arr[(arr.findIndex(x => x[0] === v) + 1) % arr.length][0];

function settingsMenu() {
  return new ListView({
    title: 'Settings',
    items: () => [
      { label: 'About', view: aboutView },
      { label: 'Shuffle', value: () => (settings.shuffle ? 'Songs' : 'Off'), action: () => player.setShuffle(!settings.shuffle) },
      { label: 'Repeat', value: () => labelOf(REPEAT, settings.repeat), action: () => player.setRepeat(cycle(REPEAT, settings.repeat)) },
      { label: 'EQ', value: () => settings.eq, view: () => new ChoiceView('EQ', Object.keys(EQ_PRESETS).map(k => [k, k]), () => settings.eq, (v, preview) => player.setEQ(v, !preview), true) },
      { label: 'Skin', value: () => labelOf(SKINS, settings.skin), view: () => new ChoiceView('Skin', SKINS, () => settings.skin, (v, preview) => {
        settings.skin = v; applyLook(); if (!preview) saveSettings();
      }, true) },
      { label: 'Screen', value: () => labelOf(SCREENS, settings.screen), action: () => { settings.screen = cycle(SCREENS, settings.screen); saveSettings(); applyLook(); } },
      { label: 'Backlight', value: () => labelOf(BACKLIGHT, settings.backlight), action: () => { settings.backlight = cycle(BACKLIGHT, settings.backlight); saveSettings(); actions.wake(); } },
      { label: 'Clicker', value: () => labelOf(CLICKER, settings.clicker), action: () => { settings.clicker = cycle(CLICKER, settings.clicker); saveSettings(); } },
      { label: 'Add Music…', action: () => { actions.pickFiles(); return false; } },
      ...(actions.canPickFolder ? [{ label: 'Add Folder…', action: () => { actions.pickFolder(); return false; } }] : []),
      { label: 'Remove Songs…', view: removeSongsView },
      { label: 'Install App', chevron: true, action: () => { actions.install(); return false; } },
      { label: 'Erase All Music', view: () => confirmView('Erase All Music?', 'Erase Everything', async () => {
        player.removeTracks(L.lib.tracks.map(t => t.id));
        await L.eraseAll();
        nav.pop(); toast('All music erased');
      }) },
      { label: 'Reset Settings', view: () => confirmView('Reset Settings?', 'Reset', () => {
        resetSettings(); applyLook(); player.setEQ(settings.eq); player.setVolume(settings.volume);
        actions.wake(); nav.pop(); toast('Settings reset');
      }) },
    ],
  });
}

function removeSongsView() {
  return new PickView('Remove Songs', L.allSongs, ids => {
    if (!ids.length) { nav.pop(); return; }
    nav.push(confirmView(`Remove ${ids.length} song${ids.length > 1 ? 's' : ''}?`, 'Remove', async () => {
      player.removeTracks(ids);
      await L.deleteTracks(ids);
      nav.popMany(2);
      toast(`${ids.length} song${ids.length > 1 ? 's' : ''} removed`);
    }));
  }, 'Remove Selected');
}

function aboutView() {
  let storage = '…', persisted = '…';
  const v = new ListView({
    title: 'About',
    items: () => {
      const s = L.stats();
      return [
        { label: 'Songs', value: String(s.songs) },
        { label: 'Albums', value: String(s.albums) },
        { label: 'Artists', value: String(s.artists) },
        { label: 'Playlists', value: String(L.userPlaylists().length) },
        { label: 'Music Size', value: bytes(s.bytes) },
        { label: 'Storage Used', value: storage },
        { label: 'Kept Safe', value: persisted },
        { label: 'Version', value: VERSION },
      ];
    },
  });
  navigator.storage?.estimate?.().then(e => { storage = `${bytes(e.usage)} of ${bytes(e.quota)}`; v.refresh(); }).catch(() => {});
  (navigator.storage?.persisted?.() || Promise.resolve(false)).then(p => { persisted = p ? 'Yes' : 'Not yet'; v.refresh(); });
  return v;
}
