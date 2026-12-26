<img src="public/icon.svg" width="64" height="64" alt="">

# shhhard

Give it a photo. It becomes a digital artwork.

![Sorolla's children running along the beach: one as painted, one in cream and black, one in pink](docs/sorolla.webp)

It finds the figures in the photo, one by one, and gives each its own treatment. Three round controls shape the piece: the left one changes the style, the middle one the form and the right one the colours. Everything flows from one style to the next.

- Click the picture to choose a photo, drop one on it or paste it.
- Drag the dots, or focus a control and use the arrow keys.
- Throw the die for something else.
- The knobs make small sounds as they move. The tiny speaker in the corner turns them off.
- Hold the picture to see the photo.
- Save the piece as a PNG with the arrow.

Photos never leave your device: everything, finding the figures included, happens in the browser. The first visit downloads about 80 MB of models, which are kept for the next one.

**[shhhard.pablozano.com](https://shhhard.pablozano.com)**

## Run

```sh
npm install
npm run dev
```

The first run downloads the two models and checks them. `npm run build` writes a static site to `dist`, and `npm test` then checks it in a real browser. There is no framework: one WebGL2 shader draws the piece. [How it works](docs/design.md).

## Credits

Inspired by the digital collages of Enigmatriz ([@enigmatriz](https://x.com/enigmatriz), [enigmatriz.com](https://enigmatriz.com)). This is an independent project; the code is original and it contains none of their images.

- Outlines: [ORMBG](https://huggingface.co/schirrmacher/ormbg), in its [ONNX version](https://huggingface.co/onnx-community/ormbg-ONNX). Apache 2.0.
- Telling the figures apart: [RF-DETR Seg Small](https://huggingface.co/Roboflow/rf-detr-seg-small) by Roboflow, in its [ONNX version](https://huggingface.co/Younicorn/rf-detr-seg-small-ONNX). Apache 2.0.
- Running them in the browser: [ONNX Runtime Web](https://onnxruntime.ai). MIT.
- The painting above: *Running along the Beach, Valencia* by Joaquín Sorolla, 1908. Public domain.
- The horses in the tests: [Bureau of Land Management California](https://commons.wikimedia.org/wiki/File:CONTEST_WINNER-_High_Rock_Herd_Management_Area_(29211085034).jpg), public domain.

Created in [T3 Code](https://t3.codes).
