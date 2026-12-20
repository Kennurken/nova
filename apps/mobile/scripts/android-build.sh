#!/usr/bin/env bash
# Builds the Android app on Windows from a copy under a short path: ninja cannot handle the
# depth of pnpm's node_modules. The copy is flat (`node-linker=hoisted`) and is reused.
# Usage: scripts/android-build.sh <debug|release> [abis, e.g. arm64-v8a,x86_64]
# The APK lands in apps/mobile/build/. Other systems can simply use `expo run:android`.
set -euo pipefail

variant="${1:?debug or release}"
abis="${2:-arm64-v8a}"
repo="$(git rev-parse --show-toplevel)"
copy="${NOVA_BUILD_DIR:-$HOME/nb}"
: "${ANDROID_HOME:?set ANDROID_HOME to the Android SDK}"

mkdir -p "$copy"
[ -e "$copy/.nova-build" ] || [ -z "$(ls -A "$copy")" ] || { echo "$copy is not a build copy" >&2; exit 1; }
touch "$copy/.nova-build"

# Only what the app needs, as it is in the working tree now, with deleted files gone.
rm -rf "$copy/apps/mobile/src" "$copy/packages"
cd "$repo"
git ls-files -z -co --exclude-standard -- package.json pnpm-lock.yaml pnpm-workspace.yaml \
  .npmrc tsconfig.base.json packages apps/mobile |
  while IFS= read -r -d '' file; do [ -f "$file" ] && printf '%s\0' "$file"; done |
  tar --null -T - -cf - | tar -xf - -C "$copy"

cd "$copy"
CI=1 pnpm install --filter "@nova/mobile..." --config.node-linker=hoisted --no-frozen-lockfile </dev/null
cd apps/mobile
# The native project depends only on these files: the same ones need no second prebuild.
native="$(cat app.json package.json | sha256sum | cut -d' ' -f1)"
if [ "$(cat android/.nova-native 2>/dev/null)" != "$native" ]; then
  CI=1 npx expo prebuild -p android --no-install --clean </dev/null
  echo "$native" > android/.nova-native
fi
cd android
# Expo raises CMake's path limit to 1024; under 260 CMake shortens long object names itself.
./gradlew ":app:assemble${variant^}" "-PreactNativeArchitectures=$abis" \
  -Pexpo.android.cmakeObjectPathMax=256 --console=plain </dev/null
mkdir -p "$repo/apps/mobile/build"
cp "app/build/outputs/apk/$variant/app-$variant.apk" "$repo/apps/mobile/build/nova-$variant.apk"
ls -la "$repo/apps/mobile/build/nova-$variant.apk"
