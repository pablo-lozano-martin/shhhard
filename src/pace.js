// Keeps the picture moving smoothly on slow phones. While something moves it watches the time between frames; if the phone cannot keep up
// it says to draw smaller. The page draws at full size again when everything rests.

const SIZES = [1, .75, .56, .42], SMALLEST = SIZES.length - 1, SIXTY = 1000 / 60, LOOK = 10; // judged over LOOK frames
const sorted = list => [...list].sort((a, b) => a - b);

export function createPace() {
  let size = 0, first = 0, last = 0, times = [], hopeless = false;
  let screen = SIXTY, idle = [];     // ms between frames when nothing is drawn: 8 on a fast screen, 33 on a phone saving battery
  let calm = 0, tried = false;       // frames in a row on time at a smaller size, and whether the larger one had its second chance

  function judge() {
    const due = Math.max(SIXTY, screen), late = times.filter(ms => ms > due * 1.3).length, middle = sorted(times)[LOOK >> 1];
    const uneven = screen < 12 && times.filter((ms, i) => i && Math.abs(ms - times[i - 1]) > screen / 2).length >= 4; // a fast screen that waits one turn, then two
    times = [];
    if (late < 3) {
      calm += LOOK;
      if (uneven && size < 2) { size++; calm = 0; }
      return;
    }
    calm = 0; first ||= middle;
    const enough = SIZES[size] * Math.sqrt(due / Math.max(middle, due * 1.5)) * 1.1; // the cost goes with the area
    if (size < SMALLEST) do size++; while (size < SMALLEST && SIZES[size] > enough);
    else if (middle > first * .9) { size = 0; hopeless = true; } // smaller did not help: something else is slow, so keep it sharp
  }
  return {
    get scale() { return SIZES[size]; },
    /** Once per frame. drew: whether the frame before this one drew the picture; only those say anything about its cost, the others about the screen. */
    frame(now, drew) {
      const ms = now - last, follows = last > 0;
      last = now;
      if (!follows) return;
      if (!drew) { if (idle.push(ms) === 20) { screen = sorted(idle)[3]; idle = []; } }
      else if (!hopeless && times.push(ms) === LOOK) judge();
    },
    rest() {
      last = 0; times = [];
      if (size && calm >= 90 && !tried) { size--; calm = 0; tried = true; } // perhaps it was only a bad moment
    },
    forget() { size = first = calm = 0; hopeless = tried = false; this.rest(); },
  };
}
