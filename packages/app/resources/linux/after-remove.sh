#!/bin/bash
# Replaces electron-builder's script, which passes update-alternatives the link
# instead of its target (so uninstall errors) and also runs on upgrade.
# $1 is 0 (rpm) or remove/purge (deb) only on a real uninstall.
case "$1" in
  0 | remove | purge) ;;
  *) exit 0 ;;
esac

if type update-alternatives >/dev/null 2>&1; then
  update-alternatives --remove 'embroider-design' '/opt/Embroider Design/embroider-design' || true
fi
rm -f '/usr/bin/embroider-design'
