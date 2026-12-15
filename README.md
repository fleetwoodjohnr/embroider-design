# Embroider Design

Free, open-source embroidery design software for **Windows and Linux**. Turn a
picture into stitches, add shapes, icons and lettering, watch the design sew
stitch by stitch, and export a file your machine reads: Brother PES, Janome
JEF, Pfaff/Husqvarna VP3, Singer XXX, Melco EXP or Tajima DST. No
subscription, and no format add-ons to buy.

![Embroider Design with a traced picture and lettering in a 5×7 hoop](docs/screenshots/design.png)

## Install

Download from the
[latest release](https://github.com/fleetwoodjohnr/embroider-design/releases/latest).

| Your computer | Download | Then |
|---|---|---|
| **Windows** 10 or 11 | `Embroider-Design-<version>-setup.exe` | Run it. At *"Windows protected your PC"*, click **More info ▸ Run anyway** (the installer is not code-signed yet). |
| **Fedora**, RHEL, openSUSE | `embroider-design-<version>.x86_64.rpm` | `sudo dnf install ./embroider-design-*.x86_64.rpm` |
| **Ubuntu**, Debian, Mint, Pop!_OS | `embroider-design_<version>_amd64.deb` | `sudo apt install ./embroider-design_*_amd64.deb` |
| **Any Linux** | `Embroider-Design-<version>-x86_64.AppImage` | `chmod +x Embroider-Design-*.AppImage` then run it |

If you have an older download in the same folder, replace the `*` with the new
version number. Then start **Embroider Design** from your Start menu or applications menu.

The Windows app and the AppImage update themselves: they check for a new
version every 30 minutes, download it in the background, and ask before
restarting. Native Linux packages check automatically and offer the matching
download for installation through the system installer.

If the AppImage will not start, it usually needs FUSE 2 (`sudo apt install
libfuse2t64` on Ubuntu 24.04, `sudo dnf install fuse-libs` on Fedora), or, on
Ubuntu 24.04, the `--no-sandbox` flag. The full guide, with every distribution
and every fix, is [`docs/installing.md`](docs/installing.md).

## How to use it

### 1. Start with a picture, a shape or some words

The app opens on an empty hoop with four choices. You can also drag a picture,
a design or a machine file straight onto the window.

![The start screen: turn a picture into stitches, add a shape, add lettering, or open a design](docs/screenshots/start.png)

For a shape, open **Shapes** on the left, pick a category or search, click a
shape, then click in the hoop (or drag to size it). There are 347, including
120 thread-textured miniatures: dogs, pets, holidays and occasions.

![The Shapes panel on Pets, showing the traced dog miniatures](docs/screenshots/shapes.png)

### 2. Turn a picture into stitches

Choose a PNG, JPG, SVG, WebP, BMP or GIF and say how wide it should be on the
fabric. The app picks the thread colours, removes the background and shows you
the **actual stitches** before anything is added, with a warning if a detail is
too small to sew. Clip-art gets one thread per flat colour, matched exactly.

![Picture to stitches: the original, its thread colours and the stitch preview](docs/screenshots/picture.png)

**More options** has the rest: number of colours, background handling, edge
smoothing and colour merging. A page of many icons can be cut up and saved as
separate shapes instead.

### 3. Add lettering

28 bundled typefaces (mostly script and cursive) plus every font on your
computer, each shown in its own style. Curve a line into an arch or a circle.
The app checks the font's stroke width at your size and says whether it will
hold as satin stitching.

![Lettering: the words, font list and size in the side panel](docs/screenshots/lettering.png)

### 4. Adjust anything

Click a piece of the design to change it on the right: thread colour, stitch
type (fill, satin or outline), **Light / Normal / Dense** stitching, size,
position and angle. Advanced stitch settings are one click further down for
those who want them. The **Layers** panel sets the sewing order and groups,
hides and locks pieces.

![Dark theme with the Layers panel open](docs/screenshots/dark.png)

### 5. Watch it sew

Switch the top bar to **Stitches** to see every stitch in thread colour, play
the stitch-out from the first needle drop to the last, and see each jump and
trim. The status bar's **stitch check** says "Ready to sew" or lists what to
look at: stitches too long or too short, pieces outside the hoop, layers too
small to stitch.

![The stitches view: thread-shaded preview with playback controls](docs/screenshots/stitches.png)

### 6. Export for your machine

Click **Export** and pick your machine's brand; the app chooses the format.
Save it to the top level of a FAT32 USB stick and plug it into the machine.

![The export dialog: machine brands, the stitch check and the design's size and stitch count](docs/screenshots/export.png)

Press **?** or **F1** in the app for every keyboard shortcut.

## Features

- **Picture to stitches** that keeps small details: every distinct flat colour
  gets its own thread, the background is removed cleanly (including a
  transparent PNG's own alpha), and anti-aliased edges do not leave halos or
  hairline slivers. Traces are smooth curves, not pixel staircases.
- **Clean stitch-outs**: every thread end is tied in and tied off, pieces are
  sewn in the nearest order, satin columns continue from where their underlay
  stopped, and no stitch is longer than the machine allows.
- **347 shapes and icons**: drawing shapes plus themed icons for Halloween,
  Christmas, Valentine's, weddings, Easter, Thanksgiving, the 4th of July,
  birthdays, summer, school, pets, boats, nature and Jewish holidays, plus 120
  thread-textured miniatures from The Laine Store: dogs and small pets, holiday,
  seasonal and occasion minis, and a Celebrations & milestones group. Multi-part
  icons arrive grouped, coloured and in sewing order.
- **Lettering** with 28 bundled typefaces, every installed font, curved and
  circular text, and a satin-width check at your chosen size.
- **Cut, weld and hollow** shapes into new ones, and save them to **My shapes**.
- **Install font and icon packages** from a zip in one go.
- **Open existing machine files** (`.pes`, `.dst`, `.exp`, `.jef`, `.vp3`,
  `.xxx`) to view, convert or add to them.
- **Hoop presets** (including the Brother PE900's 5"×7") with a one-click
  shrink-to-fit when a design is too big.
- Stitch count, thread changes and estimated sewing time before you export.
- Light and dark themes, following your system setting.

## Building from source

Requires Node.js 20 and npm.

```bash
git clone https://github.com/fleetwoodjohnr/embroider-design.git
cd embroider-design
npm install
npm run dev        # builds the engine, then starts the app
npm test           # engine tests (unit, round-trip and golden-file) and app tests
npm run build      # type-checks and builds the engine and the app
npm run package    # an installer for the computer you are on
```

`npm run package` makes the Windows installer on Windows and the AppImage,
`.deb` and `.rpm` on Linux (`release/` in `packages/app`). The `.rpm` needs
`rpmbuild`: `sudo dnf install rpm-build` on Fedora, `sudo apt install rpm` on
Ubuntu. `npm run package:linux -w @embroider-design/app` builds the Linux
packages explicitly.

On Windows, if packaging fails while unpacking electron-builder's `winCodeSign`
bundle ("Cannot create symbolic link"), either enable Developer Mode or
pre-extract it without the macOS tree:

```powershell
$cache = "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign"
& .\node_modules\7zip-bin\win\x64\7za.exe x -bd "$cache\winCodeSign-2.6.0.7z" `
    "-o$cache\winCodeSign-2.6.0" '-x!darwin' -y
```

The screenshots above are made by the app itself. On Linux, after a build:

```bash
xvfb-run -a -s "-screen 0 1600x1000x24" npx electron packages/app/scripts/screenshots.mjs
xvfb-run -a -s "-screen 0 1600x1000x24" npx electron packages/app/scripts/smoke.mjs
```

The second is a click-through check of the built app: picture import, saving
and renaming a shape, exporting and re-reading a PES, and saving and reopening
a design.

## Repository layout

An npm-workspaces monorepo:

- `packages/engine` — pure TypeScript core: geometry, the stitch pattern model,
  stitch generation, lettering, picture tracing, and the embroidery file
  readers and writers. No Electron or React; fully unit-tested on its own.
- `packages/app` — the Electron + React desktop app built on the engine.

More in [`docs/`](docs): [`installing.md`](docs/installing.md) for users,
[`architecture.md`](docs/architecture.md) for the design,
[`file-formats.md`](docs/file-formats.md) for the embroidery formats,
[`releasing.md`](docs/releasing.md) for cutting a release the updater will
find, and [`roadmap.md`](docs/roadmap.md).

## Important safety note

No public specification exists for every Brother PES/PEC variant used by
modern machines, and this project has been built and tested **without access
to a physical embroidery machine**. The writers are verified by automated
round-trip tests and byte-for-byte golden files, and the geometry is checked
numerically and visually — but no amount of that substitutes for thread and
fabric. **Always stitch out a small, cheap test design on your actual machine
before trusting a larger or important one.**

## License

MIT — see `LICENSE`. Third-party licenses are listed in
`THIRD_PARTY_LICENSES.md`, including the 28 bundled typefaces: 25 under the SIL
Open Font License and 3 under Apache-2.0, each shipping with its own licence
file. Lettering also uses the fonts already installed on your computer, which
are never copied into a project or an exported design.

See [Digitization and stitch-out checks](docs/digitization.md) for conversion and review guidance.
