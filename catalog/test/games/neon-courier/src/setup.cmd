@echo off
rem LaunchPlay test setup step: runs once after the game is unpacked (build.setup in meta.yaml).
echo Neon Courier set up at %DATE% %TIME% > "%~1\setup-done.txt"
echo Setup finished
