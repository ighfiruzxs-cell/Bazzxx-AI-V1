#!/usr/bin/env bash
# Menyalakan backend BAZZXX AI (Linux / macOS / Termux)
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js belum terpasang. Pasang Node.js 16+ dari https://nodejs.org lalu jalankan lagi."
  exit 1
fi
exec node server.js
