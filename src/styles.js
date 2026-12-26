// The style knob, as data: when the engine's stations change, this is the only file to edit.
// Angles are degrees clockwise from the top.
import { noise, smooth } from './tools.js';

/** Where the dice may stop. */
export const STOPS = [0, 18, 34, 54, 75, 102, 131, 157, 186, 216, 250, 284, 320];

/** The knob's drawing: one entry per sector, from one angle to another (it may pass through 0).
    ink(cell) answers whether a spot is ink or paper. The knob is 40 cells across and each cell is asked three times, top to bottom:
      i, j   the cell, counted from the top left          u, v   its centre, -1 to 1, v up          y   the height of this third of it
      angle, r   the same place as an angle and a distance   dither   0 to 1, a different threshold per cell
      on     0 in the middle of the knob, 1 from .42 outwards: how much of the style there is
    letters: the sector is written instead, with these characters.
    ground: its material on the start screen, from GROUNDS below, in blocks of step cells. */
export const SECTORS = [
  { from: 340, to: 26, letters: 'MNKAHXRDBEWGOP' }, // words
  { from: 26, to: 88, ground: 'solid', ink: ({ angle, on, dither }) => on * smooth(26, 38, angle) > dither }, // silhouettes: solid ink that starts as dither
  { from: 88, to: 172, ground: 'strokes', ink: lines },
  { from: 172, to: 233, ground: 'grain', ink: ({ u, v, on, dither }) => on * (.06 + .84 * smooth(-.45, -.95, v + u * .35)) > dither }, // photocopy
  { from: 233, to: 267, ground: 'blocks', step: 4, ink: ({ i, j, on }) => (noise(i >> 1, j >> 1) * .6 + noise((i >> 2) + 7, j >> 2) * .4) * on > .42 }, // heat, in blocks of two sizes
  { from: 267, to: 302, ground: 'tiles', step: 4, ink: tiles },
  { from: 302, to: 340, letters: '# + =  #   ' }, // the outline written in signs
];

function lines({ i, u, y, angle, on }) { // cut strokes, broad at first and finer clockwise, that swell, thin out and stop
  const fine = smooth(105, 150, angle), bent = (y + .22 * u + .05 * Math.sin(u * 6)) / (.25 - .1 * fine), n = Math.floor(bent);
  const weight = .52 + .3 * Math.sin(u * 5 + n * 2.1);
  return on > .3 && angle < 169 && Math.abs(bent - n - .5) * 2 < weight + .1 * (noise(i, n) - .5);
}
function tiles({ i, j, on, dither }) { // each four cells wide, each in another material
  const kind = noise((i >> 2) + 3, j >> 2);
  return on > dither && kind > .22 && (kind < .42 ? dither < .5 : kind < .6 ? (j & 1) === 1 : kind < .8 || (i & j & 1) === 1);
}

/** The same materials on the ground of the start screen. edge: 0 far from the corner, 1 in it. */
export const GROUNDS = {
  solid: ({ edge, dither }) => edge > .3 + .2 * dither,
  strokes({ i, j, u, v, edge }) {
    const across = u * 6.2 - v * 2.8 + .22 * Math.sin(v * 7 + u * 2), n = Math.floor(across);
    return Math.abs(across - n - .5) * 2 < edge * (.75 + .5 * noise(n, 4)) - .06 + .16 * (noise(i, j) - .5);
  },
  grain: ({ i, j, edge }) => noise(i, j) < edge * .7,
  blocks: ({ i, j, edge }) => noise(i >> 2, j >> 2) < edge,
  tiles: ({ i, j, edge, dither }) => { const kind = noise((i >> 2) + 3, j >> 2); return kind < edge && (kind < .25 ? dither < .5 : kind < .5 ? (j & 1) === 1 : (i & j & 1) === 1); },
};
/** The sector an angle falls in. */
export const sectorAt = degrees => {
  const angle = (degrees + 360) % 360;
  return SECTORS.find(({ from, to }) => from < to ? angle >= from && angle < to : angle >= from || angle < to);
};
