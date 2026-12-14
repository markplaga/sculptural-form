# Sculptural Form

A browser tool for exploring layered wall sculpture: take a shape that nests
well (a paisley, a teardrop, a comma), segment it into nested rings cut from
one board, then stack and turn the rings around a shared pivot. Spread the
rings out and arrange them by hand, see the finished piece on the wall in
birch, other woods or acrylic, and export cut sheets for the laser or CNC.
Hang finished designs in a 3D gallery you can walk through, and use a phone
as a remote for a full-screen display.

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

## Installing and updates

Open https://markplaga.github.io/sculptural-form/ and use the browser's
**Install** (or **Add to Home Screen** on a phone or tablet). The installed
app works offline (the phone remote needs internet). It checks for a new
version when it opens, when you come back to it after five minutes, and every
hour; when one is ready a banner offers **Update now** or **Later**. The
footer of the side panel shows the version and has **Check for updates**.
Your design and gallery are saved in the browser, so updating loses nothing
but the undo history.

To publish a release (PWA-UPDATE-SYSTEM v2):

```bash
tools/bump-version.sh 1.0.1 "What changed"
git commit -am "Release 1.0.1" && git push
```

The tool writes the new release into `index.html`, `sw.js` and
`version.json` and checks they agree, and that `sw.js` precaches every file
in `js/`, `css/` and `vendor/` (add a new file to `SHELL` and `SHELL_PATHS`
in `sw.js`). Pushing without bumping still updates the website, but
installed copies keep the release they have until the next bump.

## How a form is described

1. **Shape**: a closed curve through a few control points. Start from a
   preset (paisley, teardrop, flame, curl, boomerang, comma, leaf, crescent,
   bean, heart, guitar pick, ellipse, soft square, wave), draw your own in the
   **Shape** tab, or import the first path of an SVG.
2. **Layers from**:
   - *Nested rings cut from one blank* (the default): the shape is cut into
     concentric rings, each inside the next, so one board gives the whole
     set with shared cut lines. *Even band* rings are offsets of each other
     (the most rings fit); *Keep the shape* rings are scaled copies (fewer
     fit inside curls). *Cut gap* leaves a kerf-sized gap between rings;
     *Keep the centre* adds the solid core as the last piece. *Rings (up
     to)* is a maximum: the panel says when fewer fit.
   - *Scaled copies*: every layer is a separate copy of the shape, scaled
     and optionally morphed (below).
3. **Piece**: the shape cut as a ring. *Band width* is how much material is
   left; *Inner rounding* rounds the inside of the cut-out, which leaves more
   material at narrow tips, as in hand-finished pieces. A band of 0 gives a
   solid piece.
4. **Stack**: the layers, from the first (against the wall) to the last.
   Each one is turned around the **pivot** and scaled about it:
   - *Total turn*: how far the last layer is rotated from the first.
   - *Hang angle*: turns the whole piece on the wall (the cut sheets
     don't change).
   - *Last layer size*: how big the last layer is compared with the first.
   - *Turn timing* / *Size timing*: 1 spreads the change evenly. Below 1 the
     change happens early in the stack, above 1 it happens late.
   - *Drift*: slides the layers sideways as the stack builds.
   - *Wave*: a back-and-forth swing added on top of the turn.
   - *Morph*: each layer blends a little further toward a second shape.
5. **Material**: birch ply, mahogany, walnut, cherry or maple (with laser-burned
   edges), clear, frosted or tinted acrylic, an acrylic or painted colour
   gradient through the stack, or wood alternating with acrylic. *Thickness*,
   *Spacer gap* and *Off the wall* set the depth; *Stock* picks a common
   thickness (1/8 in birch by default).

## Arranging by hand

The **Arrange** tab shows the pieces from the front. Drag a piece to move it;
drag its round handle to turn it (Shift snaps to 15°); arrow keys nudge the
selected piece and `[` `]` turn it. *Spread out* lays every ring out side by
side, like pieces on the bench; *Back to stack* clears your moves. Your
arrangement shows in the 3D view and is saved with the design.

## Gallery

**Add to gallery** hangs a copy of the current design; **Gallery** opens a
room you can walk through (or open the page with `#gallery` on the end of
the address). Six example pieces are there to start; remove them from the
**Pieces** list.

- **Walk**: drag to look around; W A S D or the arrow keys to walk (Shift
  to walk faster, Q/E to turn); scroll to step forward or back. On a phone
  or tablet, use the stick at the bottom left.
- **Go to a piece**: tap it, or use ◀ ▶. **Tour** walks from piece to piece
  on its own.
- **Walk around it**: orbits a piece. Pieces on a stand can be seen from
  every side, back included; wall pieces from either side, which shows the
  layering and the shadows on the wall.
- **Pieces**: rename pieces, choose *On a wall* or *On a stand* (a plinth in
  the middle of the room), open one in the studio, or remove it.
- **Zoom**: − / + in the toolbar (or the − and + keys, 0 to reset) crop the
  view tighter or wider without moving you; the zoom carries on to the next
  piece. The phone remote has the same buttons.
- **Walls**: gallery white, warm grey, sage, deep blue or charcoal.

Each piece has its own spotlight and a placard with its name, material and
size. Only the three pieces nearest you cast shadows, to keep it smooth on
phones. The gallery is kept in this browser; a display that is being
controlled by a phone keeps its own gallery, and *Add to gallery* on the
phone adds to the display's.

## Remote: full screen on one device, controls on another

1. On the device that shows the sculpture (a TV, laptop or tablet), tap
   **Remote…** and **Show full screen on this device**. It shows a code
   and a QR code; *Full screen* hides the browser chrome.
2. On your phone, scan the QR code, or open Sculptural Form, tap
   **Remote…** and enter the code.
3. The phone becomes the control panel: every slider, preset and material
   change, plus views, light, sway, *Assemble*, and variation thumbnails,
   shows on the display straight away. *Gallery on display* switches the
   display to the gallery; ◀ ▶ and *Tour* walk it from the phone. The display's design is loaded onto
   the phone when it connects.
4. **Clean screen for a TV**: on the display, tap **Hide all controls** (or
   press **H**), or tick *Hide everything on the display* on the phone.
   Only the sculpture (or the gallery) is left. Press **H** again, or move
   the mouse and tap *Show controls*, to bring them back. **F** toggles full
   screen. Even without clean mode, controls fade after a few seconds
   without input, and so does the mouse pointer.

When casting a browser tab to a TV, open the page with `#display` on the
end of the address, press **F** for full screen and **H** to hide the
controls.

Outside Claude the devices connect peer-to-peer with PeerJS (its public
signalling server and TURN relay), so both need internet access. In the Claude artifact they use a shared room instead.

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

- **Units**: inches or millimetres (top of the panel). Designs and files are
  stored in mm; SVG and DXF are written in mm.
- Pieces scale, but the band width stays the same in every layer, as it
  does when you cut from one stock thickness.
- Engraved numbers are SVG/DXF text; some laser software wants text turned
  into outlines first.

## Layout

| File | Purpose |
| --- | --- |
| `js/presets.js` | Preset shapes, control-point reduction, SVG normalizing |
| `js/geometry.js` | Splines, nested-ring segmenting, morphing, layer transforms, ring cut-outs and overlap checks (Clipper), score lines, nesting tests |
| `js/scene3d.js` | Three.js wall scene, wood and acrylic materials, views, assembly animation |
| `js/editor2d.js` | The shape editor canvas |
| `js/export.js` | Nesting, sheet layout, SVG / DXF / STL export |
| `js/variations.js` | Variations, random designs, thumbnails |
| `js/settings.js` | Defaults, save / load |
| `js/arrange2d.js` | The Arrange canvas: drag, turn, spread out |
| `js/gallery.js` | The walk-through gallery: room layout, spotlights, placards, walking and orbiting, gallery storage |
| `js/link.js` | Display / remote pairing (PeerJS, or a Claude room), QR codes |
| `sw.js`, `version.json`, `manifest.webmanifest`, `tools/bump-version.sh` | Install, offline use and updates (PWA-UPDATE-SYSTEM v2) |
| `js/main.js` | UI wiring, units, undo / redo, display and remote modes |
