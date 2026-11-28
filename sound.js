// The wheel "clicker": a tiny synthesized tick and/or a short vibration.
import { settings } from './settings.js';

let ctx = null, buf = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  const len = Math.floor(ctx.sampleRate * 0.006);
  buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
  return ctx;
}

export const canVibrate = typeof navigator.vibrate === 'function';

export function unlockSound() {
  const c = ensure();
  if (c && c.state !== 'running') c.resume().catch(() => {});
}

export function click(strength = 1) {
  const m = settings.clicker;
  if (m === 'speaker' || m === 'both') {
    const c = ensure();
    if (c && c.state === 'running') {
      const s = c.createBufferSource();
      s.buffer = buf;
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 1800;
      const g = c.createGain();
      g.gain.value = 0.35 * strength;
      s.connect(f).connect(g).connect(c.destination);
      s.start();
    }
  }
  if ((m === 'vibrate' || m === 'both') && canVibrate) navigator.vibrate(strength > 1 ? 18 : 6);
}
