#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

PLATFORM="${1:-android}"
TARGET_RUNTIME_VERSION="${2:-}"
if [[ "$#" -gt 2 || ( "$PLATFORM" != android && "$PLATFORM" != ios ) ]]; then
  echo "Usage: $0 [android|ios] [target-runtime-version]" >&2
  exit 1
fi

TARGET_RUNTIME_VERSION="$(node -e '
  const runtimeVersion = process.argv[1] || require("./app.json").expo.runtimeVersion;
  if (typeof runtimeVersion !== "string" || !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(runtimeVersion)) {
    console.error("Target runtime version must be usable as a directory name.");
    process.exit(1);
  }
  console.log(runtimeVersion);
' -- "$TARGET_RUNTIME_VERSION")"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
TMP_DIR="$WORK_DIR/export"

npx expo export --platform "$PLATFORM" --output-dir "$TMP_DIR"
node -e '
  const { expo } = require("./app.json");
  expo.runtimeVersion = process.argv[1];
  console.log(JSON.stringify(expo));
' -- "$TARGET_RUNTIME_VERSION" > "$TMP_DIR/expoConfig.json"
tar -czf "$WORK_DIR/update.tar.gz" -C "$TMP_DIR" .

TS="$(node -e 'console.log(Date.now())')"
REMOTE_DIR="/var/www/tpaper/data/ota/$TARGET_RUNTIME_VERSION/$PLATFORM"
STAGING_DIR="$REMOTE_DIR/.staging-$TS"

ssh tp "
  set -eu
  mkdir -p '$REMOTE_DIR'
  mkdir '$STAGING_DIR'
  trap \"rm -rf '$STAGING_DIR'\" EXIT
  tar -xzf - -C '$STAGING_DIR'
  test -s '$STAGING_DIR/expoConfig.json'
  mv -T -- '$STAGING_DIR' '$REMOTE_DIR/$TS'
  trap - EXIT
" < "$WORK_DIR/update.tar.gz"

curl -fsS \
  -H 'expo-protocol-version: 1' \
  -H "expo-platform: $PLATFORM" \
  -H "expo-runtime-version: $TARGET_RUNTIME_VERSION" \
  https://tpaper.tpgofighting.top/api/ota/manifest |
  node -e '
    let body = require("node:fs").readFileSync(0, "utf8");
    const manifestPart = body.split(/^--[^\r\n]+/m).find(part =>
      /^content-disposition:[^\r\n]*;\s*name="manifest"/im.test(part)
    );
    if (manifestPart) body = manifestPart.split(/\r?\n\r?\n/, 2)[1];

    try {
      const { id } = JSON.parse(body);
      if (typeof id === "string" && id.trim()) {
        console.log("Update ID: " + id);
        process.exit(0);
      }
    } catch {}
    console.error("OTA manifest did not contain an update ID.");
    process.exit(1);
  '
