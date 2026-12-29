#!/usr/bin/env bash
set -euo pipefail

VERSION=26.8.4
SHA256=4e9aad1a4beed29335f2b4e0880cbf63409c9e87ec99ae2de89a44870e88b1d0
HERE=$(cd "$(dirname "$0")/.." && pwd)
CACHE=${KEYCLOAK_CACHE:-$HOME/.cache/mediflow-keycloak}
PORT=${KEYCLOAK_PORT:-18080}

node "$HERE/test/browser.test.mjs"

mkdir -p "$CACHE"
if [ ! -d "$CACHE/keycloak-$VERSION" ]; then
  curl -fsSL -o "$CACHE/kc.zip" "https://github.com/keycloak/keycloak/releases/download/$VERSION/keycloak-$VERSION.zip"
  echo "$SHA256  $CACHE/kc.zip" | sha256sum -c -
  unzip -q "$CACHE/kc.zip" -d "$CACHE"
fi

WORK=$(mktemp -d)
DIST="$WORK/keycloak-$VERSION"
cp -r "$CACHE/keycloak-$VERSION" "$DIST"
mkdir -p "$DIST/data/import" "$DIST/themes"
cp "$HERE/realm/mediflow-realm.json" "$DIST/data/import/"
cp -r "$HERE/theme/mediflow" "$DIST/themes/"

export KC_BOOTSTRAP_ADMIN_USERNAME=admin
KC_BOOTSTRAP_ADMIN_PASSWORD=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
export KC_BOOTSTRAP_ADMIN_PASSWORD
export KC_HTTP_PORT=$PORT KC_HTTP_ENABLED=true KC_DB=dev-mem

"$DIST/bin/kc.sh" start-dev --import-realm > "$WORK/keycloak.log" 2>&1 &
KC_PID=$!
cleanup() {
  kill "$KC_PID" 2>/dev/null || true
  wait "$KC_PID" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

UP=0
for _ in $(seq 120); do
  if curl -fs "http://localhost:$PORT/realms/mediflow" > /dev/null; then UP=1; break; fi
  kill -0 "$KC_PID" 2>/dev/null || { cat "$WORK/keycloak.log"; exit 1; }
  sleep 1
done
if [ "$UP" != 1 ]; then cat "$WORK/keycloak.log"; exit 1; fi

if ! KEYCLOAK_URL="http://localhost:$PORT" node "$HERE/test/signin.test.mjs"; then
  grep -E "ERROR|WARN" "$WORK/keycloak.log" | tail -20 >&2
  exit 1
fi
