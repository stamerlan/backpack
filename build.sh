#!/bin/sh
# Build the app. Without arguments it compiles the native macOS host (Release),
# the frontend assets, the message catalogs, and assembles the runnable
# backpack.app. Pass --debug for a debug build of the host, and --app to also
# pack the app into a distributable zip. Other systems have no native host, only
# the assets and the catalogs are built there. The build creates and uses its
# own venv under bin/<os>-<arch>/.venv, installing the package with its tools.
set -eu

ROOT="$(cd "$(dirname "$0")" && pwd)"

PATH="$ROOT/bin/node_modules/.bin:$PATH"
export PATH
export NODE_PATH="$ROOT/bin/node_modules"

run() {
  echo "+ $*"
  "$@"
}

# Ensure the build venv exists with the package installed. A valid venv is
# reused for fast rebuilds.
ensure_venv() {
  if [ -x "$PYTHON" ] && "$PYTHON" -c pass >/dev/null 2>&1; then
    return 0
  fi
  rm -rf "$VENV"
  run python -m venv "$VENV"
  run "$PYTHON" -m pip install --upgrade pip
  run "$PYTHON" -m pip install --editable "$ROOT[dev]"
}

APP=0
CONFIG=Release
for arg in "$@"; do
  case "$arg" in
    --app) APP=1 ;;
    --debug) CONFIG=Debug ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

case "$(uname -s)" in
  Darwin) OS=macos ;;
  Linux) OS=linux ;;
  *) OS="$(uname -s)" ;;
esac
case "$(uname -m)" in
  x86_64) ARCH=x64 ;;
  arm64 | aarch64) ARCH=arm64 ;;
  *) ARCH="$(uname -m)" ;;
esac
OSARCH="$OS-$ARCH"
OUTDIR="$ROOT/bin/$OSARCH"

# Build owned venv under the arch output dir, holding the package and its tools
# (pybabel). clean.sh wipes it with the rest of bin/. A personal
# venv (e.g. at the repo root) is only for development.
VENV="$OUTDIR/.venv"
PYTHON="$VENV/bin/python"
ensure_venv
PATH="$VENV/bin:$PATH"
export PATH

if [ "$APP" = 1 ] && [ "$OS" != macos ]; then
  echo "--app is supported on macOS only" >&2
  exit 2
fi

# Native macOS host
if [ "$OS" = macos ]; then
  run "$PYTHON" "$ROOT/scripts/pyconfig.py" "$OUTDIR/pyconfig.mk"
  # relative, as make can't handle spaces in paths
  run make -C "$ROOT/src/native/macos" -j "$(sysctl -n hw.ncpu)" \
    OUTDIR="../../../bin/$OSARCH" CONFIG="$CONFIG"
fi

# Frontend assets into bin/assets
mkdir -p "$ROOT/bin"
cp "$ROOT/src/ui/package.json" "$ROOT/bin/package.json"
cp "$ROOT/src/ui/package-lock.json" "$ROOT/bin/package-lock.json"
run npm --prefix "$ROOT/bin" install
run npm --prefix "$ROOT/bin" exec -- tsc --noEmit -p "$ROOT/src/ui"
run npm --prefix "$ROOT/bin" exec -- vite build \
  --config "$ROOT/src/ui/vite.config.ts"

# Message catalogs into bin/locales
rm -rf "$ROOT/bin/locales"
cp -r "$ROOT/locales" "$ROOT/bin/locales"
run pybabel compile -d "$ROOT/bin/locales" -D backpack

if [ "$OS" != macos ]; then
  exit 0
fi

# Assemble backpack.app, with --app also pack it into a versioned zip
set -- "$OUTDIR" "$ROOT" "$OUTDIR/obj/$CONFIG/backpack"
if [ "$APP" = 1 ]; then
  set -- "$@" --archive
fi
run "$PYTHON" "$ROOT/scripts/macbundle.py" "$@"
