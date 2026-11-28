// User preferences, persisted in localStorage.
export const DEFAULTS = {
  shuffle: false,
  repeat: 'off',        // off | one | all
  clicker: 'speaker',   // speaker | vibrate | both | off
  backlight: 30,        // seconds, 0 = always on
  screen: 'color',      // color | mono | dark
  skin: 'white',
  eq: 'Off',
  volume: 0.8,
};

const KEY = 'rw.settings';

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}

export const settings = load();

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
}

export function resetSettings() {
  Object.assign(settings, DEFAULTS);
  saveSettings();
}
