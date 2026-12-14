#!/bin/sh
# Puts the two photos for the scan flows in a simulator's library: e2e/scripts/add-receipt-photos.sh <id>
# The library sorts photos by when the file was created, so it gets new copies: first the letter, then
# the receipt, which has to be the newest.
set -e
assets="$(cd "$(dirname "$0")/../assets" && pwd)"
copies="$(mktemp -d)"
trap 'rm -rf "$copies"' EXIT
for photo in no-receipt receipt; do
  cp "$assets/$photo.jpg" "$copies/"
  xcrun simctl addmedia "$1" "$copies/$photo.jpg"
  sleep 1
done
