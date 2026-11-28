// Click wheel input: circular scrolling, four ring buttons, center button,
// and press-and-hold on any of them.
const TICK = (Math.PI * 2) / 24;   // 24 clicks per full turn
const CENTER_R = 0.383;            // center button radius / wheel radius
const DRAG_START = 0.16;           // radians of travel before it counts as scrolling

function zoneOf(a) {
  // a: angle with 0 = right, +PI/2 = bottom (screen coordinates)
  if (a > -Math.PI * 0.75 && a <= -Math.PI * 0.25) return 'menu';
  if (a > -Math.PI * 0.25 && a <= Math.PI * 0.25) return 'next';
  if (a > Math.PI * 0.25 && a <= Math.PI * 0.75) return 'play';
  return 'prev';
}

export function attachWheel(wheel, center, h) {
  let st = null;

  const geo = e => {
    const r = wheel.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    return { a: Math.atan2(dy, dx), d: Math.hypot(dx, dy) / (r.width / 2) };
  };
  const flash = zone => {
    wheel.classList.add('p-' + zone);
    setTimeout(() => wheel.classList.remove('p-' + zone), 140);
  };

  wheel.addEventListener('pointerdown', e => {
    if (st || e.button > 0) return;
    const g = geo(e);
    if (g.d > 1.02) return;
    e.preventDefault();
    h.any?.();
    try { wheel.setPointerCapture(e.pointerId); } catch { /* */ }
    if (g.d < CENTER_R) {
      center.classList.add('down');
      st = { kind: 'center', id: e.pointerId, held: false };
      st.timer = setTimeout(() => { st.held = true; h.hold?.('center'); }, 600);
      return;
    }
    st = { kind: 'ring', id: e.pointerId, last: g.a, acc: 0, moved: 0, zone: zoneOf(g.a), drag: false, held: false };
    st.timer = setTimeout(() => {
      if (st && !st.drag) { st.held = true; wheel.classList.add('p-' + st.zone); h.hold?.(st.zone); }
    }, 500);
  });

  wheel.addEventListener('pointermove', e => {
    if (!st || st.kind !== 'ring' || e.pointerId !== st.id) return;
    const g = geo(e);
    let d = g.a - st.last;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    st.last = g.a;
    if (g.d < 0.2) return; // too close to the middle to read a direction
    st.moved += Math.abs(d);
    if (!st.drag && st.moved > DRAG_START) {
      st.drag = true;
      clearTimeout(st.timer);
      if (st.held) { st.held = false; wheel.classList.remove('p-' + st.zone); h.release?.(st.zone); }
    }
    if (st.drag) {
      h.rotate?.(d);
      st.acc += d;
      while (st.acc >= TICK) { st.acc -= TICK; h.tick(1); }
      while (st.acc <= -TICK) { st.acc += TICK; h.tick(-1); }
    }
  });

  const end = e => {
    if (!st || e.pointerId !== st.id) return;
    clearTimeout(st.timer);
    const ok = e.type === 'pointerup';
    if (st.kind === 'center') {
      center.classList.remove('down');
      if (!st.held && ok) h.press('center');
    } else if (st.held) {
      wheel.classList.remove('p-' + st.zone);
      h.release?.(st.zone);
    } else if (!st.drag && ok) {
      flash(st.zone);
      h.press(st.zone);
    }
    st = null;
  };
  wheel.addEventListener('pointerup', end);
  wheel.addEventListener('pointercancel', end);
  wheel.addEventListener('contextmenu', e => e.preventDefault());
}
