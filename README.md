# Centaurink

Turn your Elegoo Centauri Carbon 2 into a pen plotter: a pen holder you print yourself, and a web page that turns text, photos and SVG files into G-code.

**[Visit the site](https://aureltyson.github.io/centaurink/)** · **[Make a drawing](https://aureltyson.github.io/centaurink/app/)**

![The pen holder fitted on the Centauri Carbon 2 toolhead, in the 3D demo](docs/img/demo.jpg)

- **Nothing to buy.** Three parts printed in PETG, thumbscrew included. You only need a pen and some masking tape.
- **Nothing to install.** The generator runs in your browser. Your photos and texts are not uploaded anywhere.
- **Nothing to modify on the printer.** The holder slips over the original cover and comes off by hand.

The site is in English and French. The holder has been printed in PETG and used on the author's own Centauri Carbon 2.

> [!WARNING]
> This is a hobby project, not affiliated with Elegoo, and you use it at your own risk. It was made for the **Centauri Carbon 2**: other printers have other dimensions and other homing moves. Always home **without** the holder, and take it off before any print.

## Print the holder

Files are on the [print page](https://aureltyson.github.io/centaurink/print/) and in [`hardware/stl`](hardware/stl), already in print position. Start with PETG, 0.2 mm layers, 4 walls, 30% infill (100% for the screw) and no supports.

| File | Part | Size | Weight at most |
|---|---|---|---|
| `clamp.stl` | Clamp, caps the toolhead cover | 68 × 44 × 94 mm | 31 g |
| `carriage.stl` | Carriage, holds pens from 7 to 10.5 mm | 26 × 24 × 46 mm | 26 g |
| `screw.stl` | Thumbscrew | Ø 24 × 19 mm | 5 g |
| `plate.stl` | Clamp, carriage and thumbscrew on one plate | 104 × 56 × 94 mm | 62 g |

If the thumbscrew is stiff, print it again on its own at 98% in X and Y.

## Draw

![A card with a text and a photo turned into a line sketch, in the generator](docs/img/app.jpg)

The [guide](https://aureltyson.github.io/centaurink/guide/) shows each step in pictures. Lay out your sheet in the [generator](https://aureltyson.github.io/centaurink/app/), download the zip and copy its G-code files to a USB stick. Run them in order, on the same side of the plate and with levelling unticked:

| File | Holder | What happens |
|---|---|---|
| 1. Prepare | off | Homing, then the bed goes down. Once per session |
| 2. Set the pen | on | The nozzle stops 7 mm above the paper. Slide the pen down until it touches, then tighten the thumbscrew |
| 3. Draw | on | One lap around the frame without touching the sheet, then the drawing. One file per pen colour: set the pen again with file 2 after each change |

Always start again from file 1, with the holder off, after switching the printer on, printing a part or cancelling a file. Without it, the head sets off from a wrong position. For another drawing with the same pen, change the sheet and start its file 3 directly.

The generator handles text (Google Fonts, fonts of your computer, single-line fonts made for pens), shapes, freehand drawing, SVG files and pictures. Photos can have their subject cut out and redrawn as a line sketch, by two small neural networks that run on your graphics chip.

## How it works

- **The pen sits in front of the nozzle**, by `44.64 + d × √2 / 2` mm for a pen of diameter `d`. That is 51 mm for a 9 mm pen, so the pen reaches 256 × 205 mm: A5 fits, A4 does not.
- **The pen floats.** It is set with the nozzle at 7 mm and draws at 5 mm, so the carriage rides up 2 mm on its rail and its weight presses the tip down. This absorbs small height errors. Between strokes the bed drops 15 mm, so that a pen set too low leaves no mark on the way to the next stroke. The generator has a slider for it, from 3 to 30 mm: less is faster.
- **Every file is read back before download.** The generator refuses anything outside the bed, any extrusion, any heating command and any unknown command.
- **Homing heats the nozzle.** The firmware warms it to 140 °C and gives no way around it. The heater is then switched off, but the nozzle stays hot for a while: mind your fingers. It never touches the paper.
- **No pause inside a file.** On this firmware, a pause command in a file freezes the printer, hence the separate files.

These behaviours come from the [firmware published by Elegoo](https://github.com/elegooofficial/CentauriCarbon2). A later version may behave differently, so keep a hand near the stop button on your first run.

## Develop

The site is plain HTML and JavaScript in [`docs`](docs), without a build step.

```sh
npm install
npm start     # http://localhost:8080
npm test      # geometry, G-code limits, translations
```

| Path | Content |
|---|---|
| `docs/index.html`, `docs/demo.js` | Home page, with the 3D demo |
| `docs/print`, `docs/guide`, `docs/how` | Parts to download, steps of a drawing, how it works |
| `docs/site.css` | Styles of these four pages |
| `docs/app/app.js` | Interface of the generator |
| `docs/app/core.js` | Fonts, tracing, stroke order, G-code. No DOM, so it also runs in Node |
| `docs/app/ml.js` | Runs the two networks with TensorFlow.js |
| `docs/i18n.js`, `docs/fr.js` | English texts are the keys, French is in the table |
| `hardware/pen_holder.py` | Parametric model of the holder |

To change the holder, edit the dimensions at the top of `hardware/pen_holder.py`, then:

```sh
pip install -r hardware/requirements.txt
python hardware/pen_holder.py    # writes hardware/stl
python hardware/check.py         # fits, clearances, thread, overhangs
```

The 3D demo has its own copy of the parts, `python hardware/update_demo.py` refreshes it. The pictures in `docs/img/parts` and `docs/img/steps` are renders of the same model: that script does not redo them.

## Licence

[GPL-3.0](LICENSE). The printer head in the demo comes from [OpenCentauri](https://github.com/OpenCentauri/cad). Fonts and neural networks keep their own licences, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
