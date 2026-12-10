# Embroider Design 0.8.3

Install and uninstall fixes for the Linux packages. The app itself is unchanged.

**Fixes**
- The `.rpm` installs on openSUSE, which 0.8.2 and earlier did not.
- The `.deb` no longer installs a stand-in sound library on a minimal Ubuntu
  24.04, where the app then crashed at launch.
- Removing the `.rpm` no longer reports a failed `%postun` scriptlet. Updating
  from 0.8.2 or earlier may report it one last time, from the old package; it is
  harmless.
- The install guide covers older downloads in the same folder, which make the
  `*` in the install command match two files.

**Installing the `.rpm` on Fedora**, from the folder you downloaded it to:

```bash
sudo dnf install ./embroider-design-0.8.3.x86_64.rpm
```

As with every embroidery file, test-stitch on scrap fabric before using an
important garment or finished item.
