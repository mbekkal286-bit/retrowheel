# Retrowheel

A click-wheel music player inspired by 2000s pocket players. It's an installable web app (PWA): drop your MP3s in, and they're stored on your device and play offline.

## Run it on your computer

```bash
cd "music player"
python3 -m http.server 8765
```

Open <http://localhost:8765>. In Chrome or Edge, use **Install App** under the player (or the install icon in the address bar) to get a desktop app. In Safari on a Mac, use **File › Add to Dock**.

## Put it on your phone

Phones only install web apps served over **HTTPS**, so the folder needs hosting first. Any static host works, for free:

- **Netlify Drop**: drag this folder onto <https://app.netlify.com/drop>.
- **GitHub Pages**: push this folder to a repository and turn on Pages.
- **Cloudflare Pages / Vercel**: upload as a static site, with no build step.

Then open the link on your phone:
- **iPhone (Safari):** Share → **Add to Home Screen**.
- **Android (Chrome):** menu → **Install app**.

Each device keeps its **own** library. Songs never leave the device, so add your music on each phone or computer you use.

## Adding music

- Drag and drop files or whole folders anywhere on the page (desktop).
- **Add Music** / **Add Folder** buttons, or **Settings › Add Music…** (works on phones).
- Installed Chrome/Edge desktop app: right-click an MP3 → **Open with › Retrowheel**.

MP3 tags (title, artist, album, track number, genre, year, cover art) are read automatically. Files without tags use the file name, and `Artist - Title.mp3` is split into artist and title. M4A/AAC, WAV, OGG and FLAC play too when the browser supports them, but their tags aren't read.

## Controls

| Action | Wheel | Keyboard |
|---|---|---|
| Scroll / volume | Circle your finger or mouse | ↑ ↓ / mouse wheel |
| Select | Center button | Enter |
| Back | MENU | Esc / Backspace |
| Back to the main menu | Hold MENU | Hold Esc |
| Play / pause | ⏯ | Space |
| Previous / next | ⏮ ⏭ | ← → |
| Rewind / fast-forward | Hold ⏮ / ⏭ | Hold ← / → |
| Add song to On-The-Go | Hold the center button on a song | Hold Enter |
| Screen off + pause | Hold ⏯ | Hold Space |

On **Now Playing**: turning the wheel changes the volume. Press the center button to switch to scrubbing, then turn to seek. You can also tap rows on the screen directly.

## Features

- Menus: Music (Playlists, Artists, Albums, Songs, Genres, Search), Cover Flow, Extras, Settings, Shuffle Songs, Now Playing
- Cover Flow on screen, plus full-screen Cover Flow when a phone is turned sideways
- Playlists: On-The-Go (save / clear), Top 25 Most Played, Recently Added, Recently Played, your own playlists (create, add/remove songs, rename, delete)
- Shuffle, Repeat (One / All), play counts
- 21 EQ presets (preview while scrolling, MENU cancels)
- 8 skins (Classic White, Black, Silver, Black & Red, Blue, Pink, Green, Gold) with live preview
- Screens: Color, Mono LCD, Dark
- Clicker sound and/or vibration, backlight timer, real battery level where the browser allows it
- Extras: Clock, **Orbit** (a wheel-controlled mini-game), Sleep Timer
- Lock screen, headphone and media-key controls; resumes where you left off

## Good to know

- **iPhone volume:** iOS doesn't let web pages set the volume, so the wheel shows "Use your device's volume buttons" unless an EQ preset is on.
- **Vibration** works on Android only. iPhones don't allow web vibration.
- **EQ and background play:** choosing an EQ preset sends audio through Web Audio, which some phones pause when the screen locks. If background playback stops on your phone, set EQ back to **Off** and reload.
- **Storage:** browsers can clear site data when the device is very low on space. The app asks for persistent storage (shown under **Settings › About › Kept Safe**). Installed apps are much less likely to be cleared.
- **Updating:** after changing any file, bump `VERSION` in `sw.js` so installed copies pick up the update.

## Files

```
index.html             page shell
css/style.css          device, skins, screen themes
js/app.js              startup, input, drag & drop, install
js/ui.js               navigation stack, list screens, toasts
js/menus.js            all menus and settings
js/views.js            Now Playing, Cover Flow, Clock, Orbit, text entry
js/player.js           playback, queue, EQ, lock-screen controls
js/library.js          IndexedDB storage, import, browse queries
js/id3.js              MP3 tag + duration reader
js/wheel.js            click-wheel touch/mouse input
js/sound.js            clicker sound / vibration
js/settings.js         saved preferences
sw.js                  offline cache
manifest.webmanifest   install metadata
icons/                 app icons
```
