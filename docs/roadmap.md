# Roadmap — deferred "enterprise hardening" work

The initial build focuses on a genuinely complete feature set: shape and text
design tools, layered "glyph layer" editing, multi-font lettering, image
auto-digitizing, a stitch preview renderer, and export to six machine formats
(PES, DST, EXP, JEF, VP3, XXX), packaged for Windows and Linux. The items
below were deliberately scoped out of that initial build so they could be
delivered as a solid v1 first — they are not forgotten, just sequenced later.

## Already shipped since this file was written

These were on the deferred list and are now in the product; they are recorded
here so the list below is only about work that genuinely remains.

- **Custom app icon** — one SVG, `packages/app/resources/icon.svg`, rendered to
  every PNG size by `packages/app/scripts/make-icon.mjs` under Electron.
- **Linux** — AppImage, `.deb` and `.rpm`, built and published by the release
  workflow alongside the Windows installer.
- **Auto-update** — `electron-updater` against this repository's GitHub
  Releases, checking every 30 minutes. See `docs/releasing.md`.
- **Additional hoop presets** — 4x4, 5x7, 6x10, 8x8 and a 2x2 small-item hoop,
  with portrait/landscape orientation and a per-edge overflow report.
- **Shape and icon library** — 347 entries in `packages/engine/src/library/`:
  227 authored as SVG path data, and 120 traced from The Laine Store's artwork
  by `packages/app/scripts/trace-laine.mjs`. All validated by the test suite.
  Multi-part icons instantiate as a group.
- **Bundled typefaces** — 28 open-licence faces, cursive-heavy, alongside the
  machine's own fonts, with PANOSE-based category filtering in the picker.
- **Multi-select and grouping** — Ctrl+A, Ctrl-click, Shift-click, marquee
  drag, Ctrl+G/Ctrl+Shift+G, arrow-key nudge.

## Design tiling across multiple hoopings

- Splitting a design larger than one hoop into multiple hooping sections with
  alignment/registration marks, so large designs can still be stitched in
  passes on a small-hoop machine. The hoop *presets* are done; the splitting is
  not, and it is a real piece of work — the cut has to fall between colour
  blocks and add registration stitching that the user can line up by eye.

## Thread color catalog matching

Partly done: `formats/common/thread-charts.ts` holds the Brother PEC and Janome
JEF machine charts, and PES/JEF export already maps each RGB thread onto the
nearest chart entry, because those formats store a chart index rather than a
colour. What remains is the *purchasing* side:

- A real thread-brand catalog (e.g. Isacord, Madeira) with nearest-RGB
  matching, so a design's colours map to actual purchasable thread numbers, and
  that catalog number is surfaced in the colour picker and the export summary
  as a shopping list.

## Library and lettering, further work

- **Rotation handles.** Layers carry a full affine transform and the maths is
  already there; the canvas only exposes move and scale. Rotating a placed icon
  currently means editing the transform by hand.
- **User-defined shapes.** Saving a selection to the library as a reusable
  entry, and importing an SVG as a library shape rather than a one-off layer.
- **Elliptical arcs in the path parser.** The catalogue is authored entirely in
  cubics, so `A` was left out deliberately (see `library/path-data.ts`). It
  would be needed to import arbitrary third-party SVGs.
- **Per-family font previews** rendered in the picker, so a script face can be
  judged without selecting it first.

## Editing quality-of-life

- Full undo/redo on the document store (beyond in-session React state). This is
  more pressing now that Ctrl+A followed by an arrow key moves every layer at
  once.
- Autosave and crash recovery.
- Project templates (blank hoop presets, a starter monogram layout, etc.).

## Packaging and CI polish

- **Code signing.** The installer is unsigned, so Windows SmartScreen warns on
  first run and on each update. Updates still verify by SHA-512, so this is a
  trust-prompt problem rather than a security one, but a certificate would
  remove the warning. `docs/releasing.md` covers how to wire one in.
- **GitHub Actions CI on every push/PR**: lint + test + build. The release
  workflow already builds and publishes every package on a tag; nothing yet
  checks an ordinary push.
- **Flatpak / Flathub** and a macOS build.

## Performance

- Canvas virtualization/throttling in the stitch preview for large designs
  (tens of thousands of stitches) so playback stays smooth.

## Explicit non-goals (not currently planned at all)

- Direct USB/network transfer of a design straight to the embroidery machine.
- Cloud sync or multi-user collaboration.
- A mobile companion app.
- Import of proprietary pre-digitized embroidery font formats (Wilcom BX/ESA)
  — this project digitizes standard TTF/OTF fonts on the fly instead, which
  sidesteps the licensing and font-library requirements those formats carry.

If any of the above becomes a real near-term need, it should get its own
planning pass rather than being bolted on ad hoc.
