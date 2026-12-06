#!/usr/bin/env bash
# Regenerates every Qwaddle brand asset. Requires python3 + Pillow and ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
python3 make_mascot.py
python3 ../genesis/make_genesis.py
python3 ../genesis/previews.py
python3 make_logo_icehole.py      # official logo, X avatar (brand/logo/)
python3 make_antarctica.py        # X banner + colony/build animations
python3 make_hello.py
python3 make_tech.py
# app UI art (app/public/): backdrop, banners, Qelvin sprites, gold-scarf marks
python3 make_ui_backdrop.py
python3 make_ui_banners.py
python3 make_ui_sprites.py
python3 make_ui_marks.py
# The earlier "Vault Crest" proposal: python3 make_logo.py && python3 make_identity.py
echo "brand assets written to $(cd .. && pwd)"
