#!/bin/sh
# LaunchPlay test setup step: runs once after the game is unpacked (build.setup in meta.yaml).
# Usage: setup.sh <install folder>
DIR="${1:-.}"
echo "Neon Courier set up at $(date)" > "$DIR/setup-done.txt"
echo "Setup finished: $DIR/setup-done.txt"
