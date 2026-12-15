# From artwork to stitches

The renderer decodes the image and retains its encoded bytes on the first imported
object. That object's deletion also removes the source. Existing projects retain
their stored geometry and thumbnails. New optional layer fields use the existing
JSON schema. The original is embedded in the project, so consider privacy before
sharing projects containing photographs.

The import worker detects aligned components and high-frequency intensity
reversals. It limits the working raster using the requested width and detail
profile, up to 3072 pixels. Text and fine-line modes avoid texture smoothing.
Texture suppression uses a two-pass minimum-variance neighbourhood. The palette
step reserves a background slot and can protect adjacent solid patches during
merging. The trace keeps supported low-error polygons sharp. A radial partition
fit samples each sector of the convex hull and only replaces contours when area,
colour support and junction tests agree. It can decline the fit.

A trace becomes grouped editable regions. Ungroup to change individual objects.
Layer transforms precede physical planning, including glyph transforms. The
planner measures compactness, width, corners and the principal axis of the
boundary. It assigns fill to suitable panels and delegates remaining shapes to
the stroke and region router. Distances are tenths of a millimetre. Settings
for 60 wt woven and 40 wt knit are starting estimates. Check every change on
the intended fabric.

The compile worker returns stitch commands, threads, bounds, warnings and
statistics. The renderer restores the pattern methods after structured cloning.
Changing a revision terminates obsolete work. Export waits for the active
revision. Technical and realistic views both use these commands. Thread path
excludes bobbin and machine-specific waste. The concentration warning counts
needle entries per 1 mm grid cell, including locks.

## Lettering

Keep the outlines by importing normally. For editable words, expand the
lettering section, read English or choose a trusted local .traineddata file,
correct the result, select a font and confirm. Editable text is a separate
addition. On a combined design remove the corresponding traced letters before
sewing. Check font coverage, punctuation, bearings and descenders. No language
model is downloaded on demand.

## Review

Build the engine, then run the following from the repository root with a
display or xvfb-run. Omit the filter to process the entire library. For a
comparison, point BASELINE_ENGINE at the absolute path of the previous built
engine's dist/index.js. Metrics are JSON lines on stdout. Images in
packages/app/sheet-scan/stitch-review show the 20 mm case with the same
renderer for both versions to isolate changes in the machine data.

```sh
npx electron packages/app/scripts/stitch-review.mjs spring-kite
```

Review the seven sizes individually. Look for detached dots, missing counters,
jump paths across openings, narrow light gaps and competing underlays. An
empty part or a change in colour count requires visual inspection.

## Physical validation still required

Stitch the same samples on stabilized woven cotton with 40 wt and 60 wt thread,
and stabilized knit with 40 wt. Include text, the kite and a detailed pet at
10, 15, 20, 25, 30, 40 and 60 mm where practical. Record fabric, stabilizer,
needle, thread, tension, machine, file format and speed. Compare dimensions,
corner pull, seam coverage, holes, legibility and registration before and after
washing. Count breaks, visible travel and manual cuts. Record a minimum usable
size per artwork and material. A software test cannot establish those limits.

## Software comparisons at 20 mm

| Template | Jumps before / after | Trims before / after |
|---|---:|---:|
| [Spring kite](screenshots/digitization/laine-more-seasonal-minis-spring-kite.png) | 57 / 9 | 8 / 3 |
| [Golden retriever](screenshots/digitization/laine-dog-profiles-golden-retriever-standing.png) | 45 / 38 | 7 / 7 |
| [Cherries](screenshots/digitization/laine-holiday-minis-valentine-cherries.png) | 22 / 25 | 5 / 5 |

The cherries illustrate why individual reviews matter. Additional travel may
indicate fragmentation even when a design has no length or hoop warnings.
For a complete numeric sweep run `node packages/engine/scripts/measure-catalogue.mjs`
after building. Set REVIEW_ENGINE to a different dist/index.js to measure that version.
