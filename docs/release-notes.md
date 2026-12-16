# Embroider Design 0.8.5

A rework of how pictures become stitches, aimed at sharper conversions of logos
and lettering, and stock designs that sew as separate, readable objects.

- **Logos and lettering keep their thin parts.** Flat artwork is unmixed into
  its inks with edges placed between pixels, so hairlines, serifs and counters
  survive instead of being cleaned away as anti-aliasing. Corners stay sharp.
  Lines thinner than half a pixel become running stitch rather than vanishing.
- **Stitches are planned per object.** Fills run along long shapes and turn
  away from neighbouring fills. A body with a handle or a stem is filled, and
  the narrow part is a satin column that follows its curve. Narrow strokes
  become satin, bean or running stitch by their width.
- **Coverage is measured.** The stitch check reports how much of the artwork
  has no thread over it, with physical thread width. Automatic satin that would
  fan open on an organic shape is replaced by a fill that covers it.
- **Fabric and thread.** Choose from ten fabric profiles and 40 or 60 wt thread.
  The preview draws thread at its real width.
- **Size advice.** Imported pictures and stock shapes say which width they sew
  best from and below which details are lost. A click places a stock shape at
  its recommended size.
- **Editable lettering replaces the traced letters** it was read from, in place
  and at the same size, so the words sew once.
- **Underlay stays inside the outline.** Underlay and pull compensation no
  longer bridge sharp notches, and sharp triangles get their underlay back.
- **No more three-stitch knots** where hairlines meet.
- **Fewer loose threads.** A jump across bare fabric is trimmed however short,
  and nearby fill sections are joined by a short travel inside the shape.
- **Preview:** an Objects view colours stitches by kind, and the import panel
  can show the original and the stitches side by side.
- **Stock library:** all 120 Laine Store icons retraced with smoother outlines.
  The apple cider mug now has its red apple and green leaves.

**Across the stock catalogue** (347 designs at five sizes, against 0.8.4):
artwork left without thread fell from 4.3% to 1.2% on average, and from 8.7%
to 2.6% on the Laine icons. Stitches sewn outside the artwork fell from 2,127
to 56, and stitches under 0.3 mm from 7,421 to 450. Jumps fell 14%. Trims rose
28%: cutting loops over bare fabric, and filling organic shapes in more
sections, costs machine time. No design gained an empty layer or a long
stitch.

**What has and has not been verified.** Everything above is measured in
software: the regression suite digitizes test artwork at eight sizes from 10 to
100 mm, round-trips compiled designs through all six file formats, and compares
the whole stock library against 0.8.4. None of it has been sewn yet. The fabric
profiles and size advice are starting estimates. `docs/physical-validation.md`
describes the sew-out that will confirm or correct them, and
`node packages/engine/scripts/export-samples.mjs` writes the sample files.

Known weaknesses are listed at the end of `docs/digitization.md`.
