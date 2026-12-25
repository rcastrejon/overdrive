#!/usr/bin/env bash
# Installs everything a fresh clone needs to preview, test and build Overdrive.
# Run it once, from the repository root (never on its own through npm install):
#
#   npm run setup
#
# Linux (apt): asks for sudo once to install the packages for the desktop
# preview (SDL2, OpenGL, curl, libarchive, OpenSSL, clang), the PS5 build
# (LLVM 18, ninja, nasm, exfatprogs) and the tests (bsdtar), then Pillow for
# the asset baking and the framework's npm packages.
# macOS (Homebrew): the native packages through brew, plus a ps5-react/.venv for
# Pillow made by uv. uv and Node 18 or newer (from any installer) must already be
# there; uv supplies Python itself.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"

case "$(uname -s)" in
Linux)
    command -v apt-get >/dev/null || { echo "error: only apt-based Linux is scripted; see README 'Build it yourself' for the package list" >&2; exit 1; }
    echo "→ apt packages (sudo)"
    sudo apt-get update
    sudo apt-get install -y \
        build-essential cmake clang ninja-build nasm pkg-config git curl unzip zip zstd \
        libsdl2-dev libgl-dev libcurl4-openssl-dev libarchive-dev libarchive-tools liblzma-dev libssl-dev zlib1g-dev \
        clang-18 llvm-18 llvm-18-dev exfatprogs \
        nodejs npm python3 python3-pil
    ;;
Darwin)
    command -v brew >/dev/null || { echo "error: Homebrew is needed: https://brew.sh" >&2; exit 1; }
    command -v uv >/dev/null || { echo "error: uv is needed: https://docs.astral.sh/uv (or 'brew install uv')" >&2; exit 1; }
    for tool in node npm; do
        command -v "$tool" >/dev/null || { echo "error: $tool is needed; install Node 18 or newer" >&2; exit 1; }
    done
    echo "→ Homebrew formulae"
    brew install cmake sdl2 llvm@18 nasm ninja curl libarchive xz openssl@3
    echo "→ Python environment"
    (cd "$root" && npm run --silent setup:mac)
    ;;
*)
    echo "error: unsupported OS $(uname -s)" >&2
    exit 1
    ;;
esac

echo "→ framework npm packages"
(cd "$root/ps5-react" && npm ci)

echo "→ checking"
case "$(uname -s)" in
Darwin)
    "$root/ps5-react/.venv/bin/python" -c "import PIL; print('Pillow', PIL.__version__)"
    tools="cmake clang ninja nasm node newfs_exfat hdiutil"
    ;;
*)
    python3 -c "import PIL; print('Pillow', PIL.__version__)"
    tools="cmake clang ninja nasm node mkfs.exfat"
    ;;
esac
for tool in $tools; do
    printf '%-10s %s\n' "$tool" "$(command -v "$tool" || echo MISSING)"
done
echo
echo "Ready. Next: npm run preview (desktop window), npm run build (Overdrive.exfat)."
echo "On macOS the :mac variants (preview:mac, dev:mac, build:mac) use ps5-react/.venv."
echo "The first preview and the first build download and compile the pinned dependencies; that takes a while."
