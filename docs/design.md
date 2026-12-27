# shhhard

Give it a photo and it is redrawn as a digital artwork. Three round controls: the left one is the style, the middle one the form, the right
one the colours. A die throws all three.
Inspired by the digital collages of Enigmatriz (@enigmatriz). The code is original.

## What matters, in order
1. Beauty. Any point of the three controls has to stand as a piece. A treatment that only works sometimes is taken out.
2. The photo. Its figures stay recognisable: treatments follow their outline, their size and their light.
3. Fluidity. Every control moves in time and every style flows into the next. Nothing pops or jumps.
4. Restraint. The screen holds the picture, three circles, a die, a save mark, a tiny sound switch and a signature. No labels, menus or captions.

## Taste, for every point of the map
- Few flat inks, black and cream, and one loud colour that rules. Very fine grain.
- Edges are torn, printed or made of cells. Never soft, never smooth.
- Several figures in a photo: each gets its own treatment, and one of them often stays a photograph.
- Letters are small and belong to the texture. Cells come in several sizes.
- Not every piece is loud. The form control rests in the middle and does nothing there.

## How
- `engine/engine.js` draws everything with one WebGL2 shader. The style control is a rim of thirteen stations (type, figures, paper, inks,
  patches, shapes, torn, stream, shade, print, thermal, tiles, echo) and one set of numbers travels between them, so any place in between is a style too.
  The form control has four sides: flames up, tone ink right, contour lines down, drips left.
- A shader takes a phone up to seconds to make, and nothing can be drawn meanwhile. So the engine makes a small fixed set once, while nothing moves. Only
  where drawing with those is too slow does it make lighter ones, and only after a finger, never after the die: the next throw lands somewhere else.
- `engine/reader.js` works out, in two workers, what the engine needs to know about a photo: tones, distances to the outline, the current round
  the figures. It starts before the figures are known with all that does not depend on them.
- `palette.js` places the colours: the photo's own in the middle, six inks round the rim, mixed in OKLab and OKLCH.
- `finder/` finds the figures. `finder-worker.js` runs two models: a detector says how many figures there are and roughly where, then a cut-out
  gives the outline. `merge.js` joins them: whose each pixel is, figures the cut-out left out, ground it took in.
- `wait.js` is what you see meanwhile. The photo appears as cells that split as far as the search is, and a patch of letters jumps from detail
  to detail, as eyes do. When the detector answers, the letters gather on each figure in its own ink; when the outline is there, they fill it and
  let go. On the first visit a thin line under the picture shows how much of the models has arrived.
- `prepare.js` reads the photo in a worker: upright, cropped to between 1:2 and 2:1, 2400 px on its long side, sharpened.
- `pace.js` watches the time between frames and draws smaller on slow phones while something moves.
- `sound.js` makes the knobs sound: a small notch every so much travel, in the material of each sector, a note per colour, and air that rises with
  the speed, barely there. A throw of the die is a single knock. Dry and short: no echo. It is all worked out in the browser, stays very quiet, and
  sleeps when nothing moves.
- `presets.js` holds twenty chosen combinations. The die brings one of them half the time.
- `main.js` holds the state and one animation loop. The style sheet places everything, without script.

## Browsers
- The models use several threads, which needs an isolated page: `public/_headers` online, `vite.config.js` here.
- Safari 27.2 sometimes closes the page when several threads run code it is still compiling. From version 27 on it gets one thread, which takes about
  twice as long. If any browser goes away in the middle of a search, its next visit uses one thread as well.
- WebGPU was no faster with these models, so it is not used.
- Models are cut into parts of 16 MB, because the host takes files of up to 25.

## Rejected
- Papercut, cloth, windows, smooth waves, kaleidoscopes, fields of plain colour: they look like templates.
- Giant letters, small circles, loose squares and hollow frames: decoration on top of the photo, not a reading of it.
- Blurring the photo.
- A second control made of glitches: it only added noise. Each side is now one clear thing.
- Undo, sharing combinations, texts on the screen.
