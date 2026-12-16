# From artwork to stitches

Importing a picture runs one pipeline, `digitizeArtwork` in
`packages/engine/src/autodigitize/digitize.ts`. The import worker, the tests and
the review scripts all call it, so what the tests measure is what the app does.
`docs/architecture.md` describes each stage; this page covers what to expect,
how to check it, and what is still weak.

The renderer keeps the encoded original on the first imported object, and
deleting that object removes it. The original is embedded in the project, so
think about privacy before sharing a project that contains a photograph.

## What happens to a picture

1. **Flat artwork or a picture?** Logos, lettering and clip art are flat: every
   pixel is an ink, the paper, or a blend of two of them along an edge. Photos
   and pictures of real embroidery are textured.
2. **Flat artwork is unmixed into inks.** Each edge pixel is explained as a mix
   of two inks, which places the edge to a fraction of a pixel and never turns
   an anti-aliasing blend into a thread colour of its own. A hairline thinner
   than half a pixel is kept as a centreline with a measured width. Letter
   counters stay open.
3. **Textured pictures are partitioned**, after a texture-flattening filter, into
   the colours chosen in the panel.
4. **Contours** are traced between pixels, corners are kept sharp, and edges
   between corners are simplified, and smoothed for textured sources.
5. **Lettering** — three or more glyph-sized shapes on a shared baseline — is
   marked, and its layers are named "lettering".
6. **Size.** The panel shows the width the artwork sews best from, and the
   width below which details close up or disappear. "Use N mm" applies it.
   The estimate asks that letters reach a legible cap height, that counters
   stay two thread widths open, and that the strokes holding a quarter of the
   thread are at least one pass wide; specks of tracing noise do not count.
   Stock icons go further: the library build compiles each one from that
   estimate upward and recommends the first size with no fabric-side warning.

## Stitches

Every region is planned on its own:

- **Fills** run along a long shape and at 45° across a compact one. A fill next
  to another fill at a similar angle is turned, so neighbouring objects read
  apart.
- **A broad body with narrow limbs**, such as a mug and its handle, is filled
  with the limbs sewn as satin columns that follow their curve.
- **Narrow strokes** are satin when they are at least a satin column wide
  (0.8 mm for 40 wt, 0.6 mm for 60 wt), a triple bean down the centre when
  thinner, and a running stitch for hairlines.
- **Coverage is checked.** An automatic satin that would leave more than 4% of
  its shape bare is compared with a fill, and the one that covers better is
  sewn. Lettering keeps satin.
- **Travel** across fabric the design leaves bare is trimmed however short
  it is. Fill sections of one shape within 5 mm of each other are joined by
  travel inside the shape.

Resizing re-plans everything from the geometry. A 20 mm placement is not a
scaled copy of a 60 mm one: thin parts that are satin at 60 mm become bean or
running stitch at 20 mm.

## Fabric and thread

Choose the fabric and the thread weight in the import panel. Ten fabric
profiles (woven cotton, stretch woven, knit, sweatshirt, T-shirt, towel,
canvas, denim, fleece, delicate) set density, pull compensation and underlay,
and name the stabilizer they assume. 40 wt thread is drawn 0.4 mm wide in the
preview and 60 wt 0.3 mm, the widths the coverage check uses too. All of these
are starting estimates; `docs/physical-validation.md` is how to confirm them.

## Lettering

Normal import keeps the letters as drawn, planned as strokes. For editable
words, open "Recognize or correct lettering", read English (or choose a local
.traineddata file), correct the text, pick a font and confirm. When the trace
found a line of lettering, the text is sized and placed over it and the traced
letters are left out of the import, so the words sew once. No language model is
downloaded.

## Stitch check

The stitch check lists facts about the file — hoop fit, empty layers, trims —
apart from predictions about thread on fabric: coverage, long and tiny
stitches, needle concentration. Where a layer sews nothing, one click sews it
as running stitch instead.

## Review

Build the engine, then run with a display or `xvfb-run`:

```sh
npx electron packages/app/scripts/stitch-review.mjs apple-cider
npx electron packages/app/scripts/stitch-review.mjs --image logo.png
```

Set `BASELINE_ENGINE` to an earlier build's `dist/index.js` to compare.
`REVIEW_SIZES=20,60` picks the sizes, `REVIEW_RENDER_MM` the one drawn, and
`REVIEW_DETAIL=1` writes a close-up of every version. For the whole library:

```sh
node packages/engine/scripts/measure-catalogue.mjs > catalogue.jsonl
```

The stock icons are regenerated with
`npx electron packages/app/scripts/trace-laine.mjs`. Per-icon corrections —
colour splits where the source photo blends two threads — live in its
`OVERRIDES` table.

## Measured results

Every stock shape (347 designs) compiled at 10, 20, 30, 40 and 60 mm by 0.8.4
and 0.8.5, with coverage measured by the same code for both:

| | 0.8.4 | 0.8.5 |
|---|---:|---:|
| Artwork with no thread over it, mean | 4.3% | 1.2% |
| — the 120 Laine icons, mean | 8.7% | 2.6% |
| — the 120 Laine icons, median | 7.8% | 0.7% |
| Stitches more than 0.5 mm outside the artwork | 2,127 | 56 |
| Stitches under 0.3 mm | 7,421 | 450 |
| Jumps | 84,415 | 72,517 |
| Trims | 21,490 | 27,432 |
| Stitches over 10 mm | 0 | 0 |
| Layers that sew nothing | 0 | 0 |
| Stitches | 3.35 M | 3.46 M |
| Compile time, all 1,735 | 98 s | 135 s |

Stitches outside the artwork came from the polygon offset: at a sharp notch
it bevelled where the offset edges overlap, pruning dropped the bevel's ends,
and the chord left behind bridged the notch. Underlay and pull compensation
then sewed across the gap — the fine snowflake's arms, the maple leaf's lobes,
the counter of a serif F. The same fault made any triangle with a corner
under 60° lose its underlay. Short stitches came mostly from skeleton stubs
where hairlines meet, each sewn as a three-stitch bean on one spot.

Trims rise because travel across bare fabric is now cut however short it is,
and because organic shapes are filled rather than fanned in satin, in more
sections. Both trade machine time for loose loops and bare fabric.

Before and after, at 60 mm:

![Apple cider mug](screenshots/digitization/more-seasonal-minis-fall-apple-cider.jpg)
![Chinchilla](screenshots/digitization/pets-and-animals-chinchilla-oat-sprig.jpg)
![Golden retriever](screenshots/digitization/dog-profiles-golden-retriever-standing.jpg)
![Valentine cherries](screenshots/digitization/holiday-minis-valentine-cherries.jpg)
![Spring kite](screenshots/digitization/more-seasonal-minis-spring-kite.jpg)

The regression suite (`packages/engine/test/autodigitize/fidelity.test.ts`)
digitizes a synthetic serif monogram at 10, 15, 20, 25, 30, 40, 60 and 100 mm:

| Width | Shape overlap (IoU) | Thread coverage | Advice |
|---:|---:|---:|---|
| 10 mm | 0.97 | 45% | flagged: 40 mm recommended |
| 15 mm | 0.97 | 78% | flagged: 30 mm recommended |
| 20 mm | 0.97 | 87% | |
| 30 mm | 0.98 | 90% | |
| 40 mm | 0.97 | 92% | |
| 60 mm | 0.97 | 99.5% | |
| 100 mm | 0.97 | 99.7% | |

Coverage below about 95% comes from strokes narrower than a satin column, sewn
as a bean down the centre: on fabric they read slightly thinner than drawn.

## Known weaknesses

- **No physical sew-outs yet.** Sizes, densities and fabric profiles are
  estimates until `docs/physical-validation.md` has been followed.
- **Travel inside fills** of up to 5 mm is sewn on top of the fill as a
  same-colour line rather than routed under stitching still to come; longer
  moves are trimmed, which costs time.
- **Below their minimum size** icons lose coverage. At 10 mm — under every
  stock icon's 20 mm minimum — the fishing lure, housewarming, budgie,
  shell-and-wave and pine-and-bow leave 12–20% bare, more than in 0.8.4.
- **Serif letters may fill instead of satin.** Where satin columns would leave
  serifs and joins bare (the NF-style monogram leaves about 11%), the letter is
  filled; it covers, but reads flatter than satin. Repairing the gaps around
  satin would keep it.
- **Satin limbs on organic shapes** can still fan where a leg bends, as on the
  golden retriever's back leg.
- **A fill whose inset folds** — a shape with necks narrower than 1 mm — sews
  without underlay rather than with underlay outside its outline.
- **Satin at sharp corners** fans, leaving a small notch at the outer corner of
  square letters.
- **Lettering detection** needs three or more glyphs on a line; a two-letter
  monogram is planned as artwork, not as letters.
- **SVG files** are drawn at 2048 px and traced; their paths are not read
  directly.
- **Textured sources** — photos, pictures of embroidery — still depend on the
  colour count chosen; two threads the photo blends together need a per-icon
  correction in the stock library, or a higher colour count on import.
