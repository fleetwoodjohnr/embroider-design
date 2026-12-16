# Physical validation

Everything Embroider Design reports about thread on fabric is a prediction:
coverage, the recommended and minimum sizes, the stitch check's "on the fabric"
group, and the ten fabric profiles. The software can prove that a file says what
it means to say. Only a sew-out shows whether the fabric agrees. This page is
the procedure for that sew-out. Results recorded with it are what turn an
estimate into a number the app can rely on.

None of the 0.8.5 settings have been through this procedure yet. Until they
have, treat every size and density as a starting point.

## What to sew

Export the sample files with:

```sh
npm run build -w @embroider-design/engine
node packages/engine/scripts/export-samples.mjs
```

The script writes PES and DST files to `docs/samples/` for:

- a lettering ladder: the same word at 3, 4, 5, 6 and 8 mm cap height
- a serif monogram with hairlines, at 20, 40 and 60 mm
- the apple cider mug, spring kite and golden retriever, at their minimum and
  recommended sizes and at 60 mm

Sew each on 40 wt thread. The lettering ladder also comes compiled for 60 wt
(`lettering-ladder-60wt`): sew that one with 60 wt thread. `samples.json`
lists each file's stitch count, trims and the coverage the software expects.

## Fabrics

Start with stabilized woven cotton, then repeat on the fabrics you actually sew.
Each profile in `packages/engine/src/stitchgen/materials.ts` names the
stabilizer it assumes:

| Fabric | Stabilizer assumed | Pull compensation | Density factor |
|---|---|---:|---:|
| Woven cotton | Tear-away | 0.20 mm | 1.00 |
| Stretch woven | Cut-away | 0.30 mm | 1.05 |
| Knit | Cut-away | 0.30 mm | 1.10 |
| Sweatshirt | Cut-away, water-soluble topping | 0.35 mm | 1.05 |
| T-shirt | No-show mesh cut-away | 0.30 mm | 1.12 |
| Towel | Tear-away, water-soluble topping | 0.30 mm | 0.95 |
| Canvas | Tear-away | 0.15 mm | 1.00 |
| Denim | Tear-away | 0.15 mm | 0.95 |
| Fleece | Cut-away, water-soluble topping | 0.35 mm | 1.05 |
| Delicate | Tear-away | 0.15 mm | 1.15 |

A density factor above 1 spaces rows wider than the thread's base density.

## Record for every sample

- **Setup:** machine, file format, speed, needle (size and point), thread brand,
  weight and colour, bobbin thread, tension setting, hoop, fabric, stabilizer and
  topping.
- **Size:** measured width and height against the design's, and the outline's
  distortion at corners and along satin columns (pull and push).
- **Coverage:** fabric showing between rows, between colours, at satin corners
  and at fill seams. The app's coverage figure for the same file goes alongside.
- **Lettering:** the smallest cap height at which every letter is legible from
  30 cm, counters open (e, a, o, B), and no hairline missing.
- **Detail:** the smallest size at which each sample still reads as itself.
  Compare that with the app's minimum and recommended sizes.
- **Thread:** breaks, shredding, loops on top, bobbin showing on top.
- **Travel:** visible jump threads left after the machine trims, and every cut
  you had to make by hand.
- **After one wash:** puckering, distortion and coverage again.

Photograph each sample square-on under diffuse light, with a ruler in frame.

## Turning results into settings

- If a sample's coverage gaps line up with what the app reported, the coverage
  measure is right and the density for that fabric should change.
- If the fabric shows gaps the app did not predict, the thread width assumed in
  `THREADS` is too wide for that thread.
- If shapes come out narrower than designed across satin columns, raise that
  fabric's `pullMm`.
- If small lettering closes up above the app's minimum size, raise the cap-height
  limits in `packages/engine/src/autodigitize/stitchability.ts`.

Change the profile, re-export, and sew again. Record each round. A setting is
validated when two successive sew-outs agree with the app.
