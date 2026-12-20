#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

mode="${1:-release}"
case "$mode" in release|qa) ;; *) echo "Usage: $0 [release|qa]" >&2; exit 64;; esac
npm run build
arch="$(uname -m)"
out="$PWD/build/macos"
mkdir -p "$out"
stage="$(mktemp -d "$out/.stage.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
name=Threadboard
bundle=local.threadboard.desktop
sources=(native/Assets.swift native/Assistant.swift native/Threadboard.swift)
flags=()
if [[ "$mode" = qa ]]; then
  name="Threadboard QA"
  bundle=local.threadboard.desktop.qa
  sources+=(native/DesktopQA.swift)
  flags+=(-D THREADBOARD_QA)
fi
app="$stage/$name.app"
mkdir -p "$app/Contents/"{MacOS,Resources}
/usr/bin/ditto dist "$app/Contents/Resources/board"
/usr/bin/swiftc -target "$arch-apple-macosx14.0" -swift-version 5 -O -parse-as-library ${flags[@]+"${flags[@]}"} "${sources[@]}" -o "$app/Contents/MacOS/Threadboard"
/usr/bin/swift native/Icon.swift "$stage/Threadboard.iconset"
/usr/bin/iconutil -c icns "$stage/Threadboard.iconset" -o "$app/Contents/Resources/Threadboard.icns"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleDevelopmentRegion</key><string>en</string>
<key>CFBundleDisplayName</key><string>$name</string>
<key>CFBundleName</key><string>$name</string>
<key>CFBundleIdentifier</key><string>$bundle</string>
<key>CFBundleExecutable</key><string>Threadboard</string>
<key>CFBundleIconFile</key><string>Threadboard</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.3.0</string>
<key>CFBundleVersion</key><string>6</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
/usr/bin/plutil -lint "$app/Contents/Info.plist"
/usr/bin/codesign --force --sign - "$app"
/usr/bin/codesign --verify --strict "$app"
if [[ -e "$out/$name.app" ]]; then
  mv "$out/$name.app" "$stage/previous.app"
fi
if ! mv "$app" "$out/$name.app"; then
  if [[ -d "$stage/previous.app" ]]; then mv "$stage/previous.app" "$out/$name.app"; fi
  exit 1
fi
echo "$out/$name.app"
