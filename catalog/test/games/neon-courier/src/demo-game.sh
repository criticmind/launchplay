#!/bin/sh
# LaunchPlay demo game. Writes a save file, shows a message and exits when it is closed.
# Usage: demo-game.sh <title> <save folder>
TITLE="${1:-Demo game}"
SAVES="${2:-$HOME/.launchplay-demo}"
mkdir -p "$SAVES"
N=$(ls "$SAVES" | wc -l | tr -d ' ')
FILE="$SAVES/save-$((N + 1)).txt"
echo "$TITLE: saved at $(date)" > "$FILE"
MSG="$TITLE is a LaunchPlay demo game. Progress saved to $FILE"
if command -v osascript >/dev/null 2>&1; then
  osascript -e "display dialog \"$MSG\" with title \"$TITLE\" buttons {\"Quit\"} default button 1" >/dev/null 2>&1
elif command -v zenity >/dev/null 2>&1; then
  zenity --info --title="$TITLE" --text="$MSG" >/dev/null 2>&1
else
  echo "$MSG"
  sleep 5
fi
