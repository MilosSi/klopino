#!/usr/bin/env bash
# Playwright's chromium needs a few system libraries (libnspr4, libnss3,
# libasound2) that WSL images often lack. Without sudo we can't apt-get
# install them — but we CAN download the .debs and extract them locally;
# playwright.config.ts points LD_LIBRARY_PATH here when the dir exists.
# CI does not use this (it runs `playwright install --with-deps`).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .playwright-libs/debs
cd .playwright-libs/debs
apt-get download libnspr4 libnss3 libasound2t64
for deb in *.deb; do dpkg -x "$deb" ..; done
cd ..
rm -rf debs
echo "playwright browser libs extracted to $(pwd)"
