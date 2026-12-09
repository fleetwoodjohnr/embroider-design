# The Laine Store icons

The source artwork for the 120 `laine-` shapes in the built-in library: four
packs of 384 × 384 transparent PNGs in a miniature stitch style, with their
sheets and read-me files exactly as supplied. The same 40-icon pack also came
as a zip; the two were identical, so it is here once.

| Pack | Icons |
|---|---|
| The-Laine-Store-40-Embroidery-Icons | 40: pets, seasons, holidays, life events |
| Laine-Holiday-and-Special-Occasion-20-Icons | 20 holiday and special-occasion minis |
| Laine-Holiday-Seasonal-and-Occasion-30-Minis | 30 holiday, seasonal and occasion minis |
| Laine-Mini-Pet-Embroidery-30-Icons | 30 dogs and small pets |

Contributed by The Laine Store under this project's MIT licence. These files
are pictures, not stitch files: the app ships shapes traced from them, and
these originals stay out of the installers.

## Regenerating the shapes

```sh
npm run build -w @embroider-design/engine
xvfb-run -a npx electron packages/app/scripts/trace-laine.mjs
```

That rewrites `packages/engine/src/library/data/laine.generated.ts` and draws
review sheets, each original beside its trace, into
`packages/app/sheet-scan/laine-review/`. Pass words to trace only the icons
whose path contains them (for tuning): `... trace-laine.mjs stork laurel`.
Per-icon settings go in the script's `OVERRIDES`.
