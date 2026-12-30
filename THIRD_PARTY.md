# Third-party content

Everything else in this repository is under the [GPL-3.0](LICENSE).

## Printer head

`docs/model.json` contains simplified meshes of the Centauri Carbon 2 toolhead: `cover`, `shell`, `rear`, `hotend`, `nozzle`, `cutter` and `coupler`. They were converted from `CC2_CANVAS_step.zip` in [OpenCentauri/cad](https://github.com/OpenCentauri/cad/tree/c63a80d3026bf582296c6372a716c6e80fd5bbae), under the GPL-3.0, then reduced to fewer triangles. The dimensions of the holder were measured on the same model.

## Neural networks

| File | Source | Changes | Licence |
|---|---|---|---|
| `docs/app/models/lines.json` | [TEED](https://github.com/xavysp/TEED), © 2022 Xavier Soria Poma | BIPED checkpoint converted to JSON | [MIT](licenses/TEED-MIT.txt) |
| `docs/app/models/subject.json` | [U²-Net](https://github.com/xuebinqin/U-2-Net) by Xuebin Qin et al., small version (u2netp) | Converted to JSON, weights stored on 16 bits | [Apache 2.0](licenses/U-2-Net-Apache-2.0.txt) |

## Fonts

All fonts in `docs/app/fonts` were converted to a compact JSON format. Missing accented letters were composed from the existing ones.

| Files | Font | Licence |
|---|---|---|
| `relief` | [Relief SingleLine](https://github.com/isdat-type/Relief-SingleLine), © 2022 The Relief SingleLine Project Authors | [OFL 1.1](licenses/OFL-1.1.txt) |
| `allure` | EMS Allure, derived from Allura by Rob Leuschke | OFL 1.1 |
| `elfin` | EMS Elfin, derived from Mountains of Christmas by Crystal Kluge | OFL 1.1 |
| `felix` | EMS Felix, derived from Felipa by Fontstage | OFL 1.1 |
| `nixish`, `nixish-i` | EMS Nixish, derived from Nixie One by Jovanny Lemonad | OFL 1.1 |
| `osmotron` | EMS Osmotron, derived from Orbitron by Matt McInerney | OFL 1.1 |
| `readability`, `readability-i` | EMS Readability, derived from Source Sans Pro by Paul D. Hunt | OFL 1.1 |
| `tech` | EMS Tech, derived from Architects Daughter by Kimberly Geswein | OFL 1.1 |
| `h-*` | Hershey fonts, see below | Free use with acknowledgement |

The EMS fonts were created by Sheldon B. Michaels and converted to SVG by Windell H. Oskay, [Evil Mad Scientist Laboratories](https://www.evilmadscientist.com).

The Hershey fonts were originally created by Dr. A. V. Hershey while working at the U.S. National Bureau of Standards. The format of the font data in the original distribution was created by James Hurt, Cognition, Inc., 900 Technology Park Drive, Billerica, MA 01821. The SVG versions used here were adapted by Marty McGuire and Windell H. Oskay. The font data may be converted into any format except the one distributed by the U.S. NTIS.

## Loaded from a CDN by the pages

[three.js](https://threejs.org) (MIT), [opentype.js](https://opentype.js.org) (MIT), [TensorFlow.js](https://www.tensorflow.org/js) (Apache 2.0), [clipper-lib](https://www.npmjs.com/package/clipper-lib) (Boost) and [Google Fonts](https://fonts.google.com).

## Pictures

The cup in `docs/img/app.jpg` was traced from a photo by Rachel Michetti (CC0), the "coffee" sample of [scikit-image](https://scikit-image.org).
