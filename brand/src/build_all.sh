#!/usr/bin/env bash
# Regenerates every Qwaddle brand asset. Requires python3 + Pillow and ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
python3 make_mascot.py
python3 make_logo.py
python3 make_identity.py
python3 make_hello.py
python3 make_tech.py
echo "brand assets written to $(cd .. && pwd)"
