// A round 2D knob: a value inside the unit disc, x to the right and y up. It only keeps numbers and moves its dot;
// the page asks it to step() once per frame, so however many fingers and events there are, there is one drawing.

const EASE_IN = 16; // ms: when you press away from the dot it slides to the finger instead of jumping
const inDisc = (x, y) => { const l = Math.max(1, Math.hypot(x, y)); return [x / l, y / l]; };
const ease = t => 1 - (1 - t) ** 3;

/** hooks: ready() may it move now, moved() something changed: ask for a frame, still() no animations. */
export function createKnob(element, home, { ready, moved, still }) {
  const dot = element.querySelector('.dot'), [across, up] = element.querySelectorAll('input');
  let value = [...home], finger = null, box, target, gap, since = 0, glide = null, shownX, shownY;

  const follow = e => { target = inDisc((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2); };
  const sync = () => { across.value = value[0] * 100; up.value = value[1] * 100; };
  const set = (x, y) => { glide = target = null; value = inDisc(x, y); moved(); };
  const glideTo = (to, ms) => {
    if (still()) set(...to); else { target = null; glide = { from: value, to, ms, start: performance.now() }; moved(); }
  };

  element.addEventListener('pointerdown', e => {
    if (e.isPrimary) letGo(); // a first finger: whatever was here has gone, even if nobody said so
    if (e.button || finger !== null || !ready()) return;
    e.preventDefault();
    finger = e.pointerId; element.setPointerCapture(finger); element.classList.add('held');
    box = element.getBoundingClientRect(); // measured once: nothing is measured while dragging
    glide = null; follow(e);
    gap = still() ? [0, 0] : [value[0] - target[0], value[1] - target[1]]; since = performance.now() - 8;
    moved();
  });
  element.addEventListener('pointermove', e => { if (e.pointerId === finger) { follow(e); moved(); } });
  const letGo = () => {
    if (finger === null) return;
    const was = finger;
    finger = null; element.classList.remove('held');
    if (element.hasPointerCapture(was)) element.releasePointerCapture(was);
    moved();
  };
  const drop = e => { if (e.pointerId === finger) letGo(); };
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(end, drop);
  element.addEventListener('dblclick', () => ready() && glideTo(home, 240));

  for (const [axis, input] of [across, up].entries()) {
    input.addEventListener('input', () => { if (!ready()) return sync(); const p = [...value]; p[axis] = input.value / 100; set(...p); });
    input.addEventListener('keydown', e => {
      const s = e.shiftKey ? .2 : .05, by = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
      if (!by && e.key !== 'Home') return;
      e.preventDefault();
      if (!ready()) return;
      if (by) set(value[0] + by[0], value[1] + by[1]); else glideTo(home, 240);
    });
  }

  return {
    element, glideTo,
    /** The finger no longer counts, wherever it is: the knob has moved from under it, or the page is out of sight. */
    letGo() { letGo(); target = null; },
    get value() { return value; },
    get held() { return finger !== null; },
    /** Moves on to this moment. True while there is more to come without another event. */
    step(now) {
      if (glide) {
        const { from, to, ms, start } = glide, t = Math.min(1, Math.max(0, (now - start) / ms)), k = ease(t);
        value = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
        if (t === 1) glide = null;
      } else if (target) {
        let k = Math.exp(-Math.max(0, now - since) / EASE_IN);
        if (k < .01) k = 0;
        value = inDisc(target[0] + gap[0] * k, target[1] + gap[1] * k);
        if (!k && finger === null) target = null;
        if (k) return true;
      }
      if (!glide && finger === null) sync();
      return !!glide;
    },
    /** The value is there at once, and is home from now on. */
    settle(to) { home = to; glide = target = null; value = [...to]; sync(); },
    /** reach: 0 leaves the dot at from, 1 puts it where the value is. */
    show(reach, [x, y] = [0, 0]) {
      x += (value[0] - x) * reach; y += (value[1] - y) * reach;
      if (x === shownX && y === shownY) return;
      shownX = x; shownY = y;
      dot.style.transform = `translate3d(${x * 50}%,${y * -50}%,0)`;
    },
  };
}
