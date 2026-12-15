# Embroider Design 0.8.4

- Imported pictures now support adaptive texture cleanup, small detail preservation,
  editable grouped regions, material choices and a vector comparison.
- Regenerated all 120 Laine Store templates. The 20 mm spring kite now compiles
  to three color blocks, nine jumps and three trims. Results vary by artwork.
- Lettering uses the final design dimensions during stitching. Recognize English
  locally or select a local language file, then correct the text and choose a font.
- Switch between realistic embroidery and technical stitches in Preview.
  Compiling runs in a worker. Export waits for the latest geometry.
- Fixed VP3 travel between separate runs within one color.
- Native Linux builds now check GitHub at startup and every 30 minutes.
  Download the offered package and install it with the system installer.
  Windows and AppImage users retain background downloads.

**Upgrading from an earlier Linux package** requires downloading the matching
.deb or .rpm once. On Fedora use the following command from the download folder.

```bash
sudo dnf install ./embroider-design-0.8.4.x86_64.rpm
```

Recognition requires review. Test on scrap fabric with your intended stabilizer
before stitching a garment. The miniature settings have been evaluated in
software and still need physical sew-outs.
