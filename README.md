# Sculptural Form

A browser tool for exploring layered wall sculpture: take a shape that nests
well (a paisley, a teardrop, a comma), cut it as a thin ring, then stack copies
that grow and turn around a shared pivot. See the finished piece on the wall
in wood or acrylic, then export cut sheets for the laser or CNC.

![the default paisley form](docs/screenshot.png)

## Running it

No build step. Serve the folder with any static web server and open
`index.html`:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

(Opening the file directly via `file://` won't work, because browsers block ES
modules there.) Three.js and Clipper are in `vendor/`, so it works offline.

## How a form is described

1. **Shape**: a closed curve through a few control points. Start from a
   preset (paisley, teardrop, flame, curl, boomerang, comma, leaf, crescent,
   bean, heart, guitar pick, ellipse, soft square, wave), draw your own in the
   **Shape** tab, or import the first path of an SVG.
2. **Piece**: the shape cut as a ring. *Band width* is how much material is
   left; *Inner rounding* rounds the inside of the cut-out, which leaves more
   material at narrow tips, as in hand-finished pieces. A band of 0 gives a
   solid piece.
3. **Stack**: *Layers* copies, from the first (against the wall) to the last.
   Each one is turned around the **pivot** and scaled about it:
   - *Total turn*: how far the last layer is rotated from the first.
   - *Last layer size*: how big the last layer is compared with the first.
   - *Turn timing* / *Size timing*: 1 spreads the change evenly. Below 1 the
     change happens early in the stack, above 1 it happens late.
   - *Drift*: slides the layers sideways as the stack builds.
   - *Wave*: a back-and-forth swing added on top of the turn.
   - *Morph*: each layer blends a little further toward a second shape.
4. **Material**: mahogany, birch, walnut, cherry or maple (with laser-burned
   edges), clear, frosted or tinted acrylic, an acrylic or painted colour
   gradient through the stack, or wood alternating with acrylic. *Thickness*,
   *Spacer gap* and *Off the wall* set the depth.

## Exploring

- **Ideas** (under the 3D view): *Vary this* makes six variations of the
  current design; *How far* sets how different they are. *Surprise me*
  starts from random presets. Click a thumbnail to use it. Undo brings back
  the previous design.
- **Views**: front, angled, side (shows the layering), below. Drag to orbit,
  scroll or pinch to zoom. *Light* moves the raking light to change the
  shadows; *Sway* gently rocks the camera; *Assemble* puts the layers on one
  by one.
- **Mirrored pair**: shows a left and right sculpture, as in a diptych.
- **Explode view** spreads the layers apart to inspect them (display only).

## Making it

The **Cut sheets** tab lays every piece out on your stock size:

- **Nest inside holes**: smaller rings are cut from inside the holes of
  larger ones, like nesting dolls, which saves a lot of material.
- **Engrave layer numbers**: 1 is the layer against the wall. On a mirrored
  pair the second set is numbered 1′, 2′, …
- **Score glue guides**: a light score line on each piece showing exactly
  where the next layer sits.

Exports:

| Button | What you get |
| --- | --- |
| Download SVG | All sheets in one file, in mm. Red = cut, blue = score, black = engrave, green dashed = sheet edge (not for cutting). Each sheet also has its own SVG button. |
| Download DXF | Same, as R12 polylines on layers `CUT`, `SCORE`, `ENGRAVE`, `SHEET`. |
| STL | The assembled sculpture as a mesh, for rendering or 3D printing a maquette. |
| Photo | A PNG of the current 3D view. |
| Save / Open | The whole design as a `.form.json` file. |

The design is also kept in the browser, so a reload picks up where you left
off.

The **Numbers** panel shows the overall size, depth from the wall, cut
length, material used and the smallest contact area between neighbouring
layers. It warns when a layer barely touches, or doesn't touch, the one
below it, so it would need a spacer or a pin.

## Notes

- Units are millimetres throughout.
- Pieces scale, but the band width stays the same in every layer, as it
  does when you cut from one stock thickness.
- Engraved numbers are SVG/DXF text; some laser software wants text turned
  into outlines first.

## Layout

| File | Purpose |
| --- | --- |
| `js/presets.js` | Preset shapes, control-point reduction, SVG normalizing |
| `js/geometry.js` | Splines, morphing, layer transforms, ring cut-outs and overlap checks (Clipper), score lines, nesting tests |
| `js/scene3d.js` | Three.js wall scene, wood and acrylic materials, views, assembly animation |
| `js/editor2d.js` | The shape editor canvas |
| `js/export.js` | Nesting, sheet layout, SVG / DXF / STL export |
| `js/variations.js` | Variations, random designs, thumbnails |
| `js/settings.js` | Defaults, save / load |
| `js/main.js` | UI wiring, undo / redo |
