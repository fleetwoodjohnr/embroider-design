# Installing and running Embroider Design

For people who just want to use the software. Nothing here requires Node.js, a
compiler, or any knowledge of the source code.

## What you need

- **Windows** 10 or 11, 64-bit, or
- **Linux** on a 64-bit PC: Fedora, Ubuntu, Debian, Linux Mint, Pop!_OS,
  openSUSE, or any other distribution through the AppImage
- About 300 MB of disk space
- An internet connection for the download and for automatic updates. The app
  itself works entirely offline once installed.

There is no Python, no runtime, and no separate embroidery-format add-on to buy
or install.

Every download is on the
[latest release](https://github.com/fleetwoodjohnr/embroider-design/releases/latest)
page. That page is the only place official builds come from.

## Windows

1. Download **`Embroider-Design-<version>-setup.exe`** (about 100 MB).
2. Double-click it.
3. **Windows will warn you.** You will see a blue box saying *"Windows
   protected your PC"*. Click **More info**, then **Run anyway**.

   This is not a sign that something is wrong. Windows shows it for any
   installer that has not been signed with a paid code-signing certificate, and
   this project does not have one yet.
4. Choose an install folder or accept the default,
   `C:\Users\<you>\AppData\Local\Programs\Embroider Design`.

You will not be asked for an administrator password: the app installs for your
user account only, which is also what lets updates apply without one.

Start it from the **Embroider Design** shortcut on your desktop or Start menu.

## Linux

Pick **one** of the three downloads.

### Fedora, RHEL, openSUSE: the `.rpm`

Download **`embroider-design-<version>.x86_64.rpm`**, then in a terminal in
your Downloads folder:

```bash
sudo dnf install ./embroider-design-*.x86_64.rpm      # Fedora, RHEL
sudo zypper install --allow-unsigned-rpm ./embroider-design-*.x86_64.rpm   # openSUSE
```

If an older download is in the same folder, the `*` matches both and the install
stops with *"conflicting requests"*. Type the new file's name instead: type
`./embroider-design-` and press <kbd>Tab</kbd> to complete it. Keep the `./`,
with no space after it, or the package manager searches online for the name.

### Ubuntu, Debian, Linux Mint, Pop!_OS: the `.deb`

Download **`embroider-design_<version>_amd64.deb`**, then:

```bash
sudo apt install ./embroider-design_*_amd64.deb
```

Keep the `./`: without it, `apt` looks for a package of that name online
instead of using the file.

### Any distribution: the AppImage

The AppImage needs no installation and is the only Linux download that **updates
itself**. Download **`Embroider-Design-<version>-x86_64.AppImage`**, then:

```bash
chmod +x Embroider-Design-*-x86_64.AppImage
./Embroider-Design-*-x86_64.AppImage
```

If it does not start:

| You see | Fix |
|---|---|
| `dlopen(): error loading libfuse.so.2` | Install FUSE 2. Ubuntu 22.04 and later: `sudo apt install libfuse2t64` (24.04) or `sudo apt install libfuse2` (22.04). Fedora: `sudo dnf install fuse-libs`. |
| `The SUID sandbox helper binary was found, but is not configured correctly` (Ubuntu 24.04 and later) | Ubuntu's AppArmor blocks the sandbox for programs it does not know. Start it with `./Embroider-Design-*-x86_64.AppImage --no-sandbox`, or install the `.deb` instead, which is set up for this. |

To get a menu entry for the AppImage, use a tool such as **Gear Lever** or
**AppImageLauncher**, or just keep it in a folder you remember.

### After installing

The `.rpm` and `.deb` add **Embroider Design** to your applications menu (it is
under Graphics), and to the terminal as `embroider-design`.

## First steps

The app opens on an empty hoop with four big choices:

1. **Turn a picture into stitches.** Choose a PNG, JPG, SVG, WebP, BMP or GIF,
   or drag one onto the window. Set how wide it should be on the fabric, and the
   app picks the thread colours, removes the background and shows you the real
   stitches before you add anything. **Add to design** puts it in the hoop.
2. **Add a shape or icon.** 347 shapes and themed icons. Click one, then click
   the hoop to drop it, or drag to set its size.
3. **Add lettering.** Type your words in the panel on the right, then pick a
   font and size.
4. **Open a design or machine file** (`.embd`, or `.pes`, `.dst`, `.exp`,
   `.jef`, `.vp3`, `.xxx`).

Click anything in the hoop to change it in the panel on the right: thread
colour, stitch type (fill, satin or outline), how dense the stitching is, its
size and position. With nothing selected, that panel shows the **stitch check**:
a short list of anything worth fixing before you sew, such as a shape too small
to stitch or a design bigger than the hoop.

The left-hand rail opens the **Picture**, **Shapes**, **Text**, **Layers** and
**Hoop** panels. **Layers** is also where you set the sewing order: layers sew
from the bottom of the list up.

Switch the top bar to **Stitches** to watch the design sew, stitch by stitch,
with every thread change, jump and trim. When it looks right, click **Export**,
choose your machine's brand, and save. The app picks the file format for you.

Press **?** or **F1** at any time for the keyboard shortcuts.

## Shapes and icons

There are 347 of them: 86 precise drawing shapes plus 261 themed icons for
Halloween, Christmas, Valentine's, weddings, Easter, Thanksgiving, the 4th of
July, birthdays, summer, school, pets, boats, nature and Jewish holidays. 120
of the icons are traced miniatures from The Laine Store: dogs and small pets,
holiday, seasonal and occasion minis, and a Celebrations & milestones group for
New Year, Diwali, a new baby, a retirement and more. Search "laine" to see them
all.

Icons made of several pieces — a snowman is body, hat, face, buttons, arms and
a carrot nose — arrive as a **group**, already coloured and in a sensible
sewing order. A group moves, scales and selects as one object. Press
**Ctrl+Shift+G** to split it apart if you want to recolour a piece or delete
one.

Anything you make can be saved to **My shapes**: select it, then **Shape ▸ Save
as a shape…**. Each saved shape has a **⋯** menu to rename or delete it.

## Fonts

The app ships **28 typefaces** and also uses every font already installed on
your computer. The bundled ones lean heavily to cursive — Great Vibes, Allura,
Alex Brush, Parisienne, Sacramento, Italianno, Tangerine, Pacifico and more —
because neither Windows nor most Linux distributions ship script faces.

On Linux it finds fonts in `/usr/share/fonts`, `/usr/local/share/fonts`,
`~/.local/share/fonts` and `~/.fonts`, including every subfolder. On Windows it
reads `C:\Windows\Fonts` and your own font folder. **Add a font file** in the
Text panel adds any other `.ttf` or `.otf`.

Whichever font you pick, the app measures its actual stroke width at your
chosen size and tells you whether it will hold as satin stitching, and what
size would work if it will not. Cursive faces are thin, so this matters more
with them than with anything else.

## Keyboard shortcuts

| Keys | What it does |
|---|---|
| `Ctrl+N` / `Ctrl+O` / `Ctrl+S` | New, open, save |
| `Ctrl+E` | Export to a machine file |
| `Ctrl+I` | Turn a picture into stitches |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+A` | Select every layer |
| `Ctrl+Shift+A` or `Esc` | Deselect |
| `Ctrl+G` / `Ctrl+Shift+G` | Group / ungroup the selection |
| Arrow keys | Nudge the selection 0.5 mm (5 mm with `Shift`) |
| `Ctrl+D` / `Delete` | Duplicate / delete the selection |
| `Ctrl+L` | Shapes and icons |
| `Ctrl+P` | Switch between the design and the stitches |
| `Ctrl+0` | Fit the hoop to the window |
| `V R E P S L F T` | Select, rectangle, ellipse, polygon, star, line, freehand, text |
| `?` or `F1` | Show all shortcuts |

On the canvas, **Ctrl-click** adds a layer to the selection, **Shift-click**
extends through the stack, and dragging on empty space rubber-bands around
everything it touches. Hold the **space bar** (or use the middle mouse button)
to pan.

## Getting a design onto your machine

Click **Export** and choose your machine's brand:

| Brand | Format |
|---|---|
| Brother, Baby Lock, Bernina Deco | PES |
| Janome, Elna, Kenmore | JEF |
| Pfaff, Husqvarna Viking | VP3 |
| Singer | XXX |
| Melco, Bernina | EXP |
| Tajima and most commercial machines | DST |

Save the file to the **top level** of a USB stick formatted as FAT32 — not
inside a folder, as many machines do not browse folders reliably — and plug it
into the machine.

For the Brother PE900: its hoop is 5" × 7" (127 × 178 mm), it sews at roughly
650 stitches a minute, and it trims jump stitches for you. The **Hoop** panel
has a PE900 preset that flags anything too large before you get to the machine.

## Updates

On Windows and with the AppImage, the app checks this project's GitHub releases
**every 30 minutes** and downloads a new version in the background.

It will never restart itself. When an update is ready it shows a banner and
waits: click **Restart** when it suits you, or the update applies quietly the
next time you quit. **Help ▸ Check for updates** checks on demand.

From 0.8.4, installed Debian and RPM packages also check GitHub automatically.
Click Download, then open the package with your system installer. Older native
versions need a one-time download from GitHub to enable these notifications.

## Where your files live

- **Designs** are saved wherever you choose, as `.embd` files. They are
  self-contained: an imported picture is stored inside the design, so you can
  reopen and re-trace it without hunting for the original.
- **Exported machine files** (`.pes`, `.dst`, …) also go wherever you choose.
- **App settings, your saved shapes, installed fonts and the font cache** live
  in `%APPDATA%\@embroider-design\app` on Windows and
  `~/.config/@embroider-design/app` on Linux. Deleting that folder resets the
  app; it does not touch your designs.

Uninstalling does not delete your designs, exported files or settings.

## Uninstalling

| Installed with | Remove with |
|---|---|
| Windows installer | **Settings ▸ Apps ▸ Installed apps ▸ Embroider Design ▸ Uninstall** |
| `.rpm` | `sudo dnf remove embroider-design` |
| `.deb` | `sudo apt remove embroider-design` |
| | Leaving 0.8.2 or earlier, the `.rpm` may report once that a `%postun` scriptlet failed, on update or removal. It is harmless; `rpm -q embroider-design` shows what is installed. |
| AppImage | Delete the file |

## If something goes wrong

| Symptom | Cause and fix |
|---|---|
| "Windows protected your PC" | Expected — the installer is unsigned. **More info ▸ Run anyway**. |
| The AppImage does not start | See the table under [Any distribution: the AppImage](#any-distribution-the-appimage). |
| Your font is missing from the list | Use **Add a font file** in the Text panel to point at any `.ttf` or `.otf`. |
| The bundled cursive fonts are missing | They live in `resources/fonts` inside the install folder (`/opt/Embroider Design` on Linux). If it is empty the install did not finish; reinstall. |
| A colour in your picture came out wrong | Open **More options** in the Picture panel and raise the number of colours, or turn off **Choose thread colours for me** and set it yourself. |
| A placed icon is one flat colour | You selected the group and changed its thread. Ungroup with Ctrl+Shift+G to colour the pieces separately. |
| The stitch check lists something | Click it in the status bar: each item says what it found and what to do about it. |
| The machine will not read the file | Confirm the format is one your machine takes, and that the file is at the top level of the USB stick, not in a folder. |
| Updates say "unavailable" | Check that this is a packaged build. Native Linux builds before 0.8.4 require a manual download. |

## Before you trust a big design

This software has been built and verified without access to a physical
embroidery machine. The file writers are checked by automated tests and
byte-for-byte fixtures, and the geometry is checked numerically — but none of
that is thread and fabric. **Stitch out a small, cheap test on your own machine
before committing to a large or important design.**
