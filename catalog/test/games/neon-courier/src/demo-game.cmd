@echo off
rem LaunchPlay demo game. Writes a save file, shows a message and exits when it is closed.
rem Usage: demo-game.cmd <title> <save folder>
set "TITLE=%~1"
set "SAVES=%~2"
if "%SAVES%"=="" set "SAVES=%APPDATA%\LaunchPlay Demo"
set "SAVES=%SAVES:/=\%"
if not exist "%SAVES%" mkdir "%SAVES%"
set "FILE=%SAVES%\save-%RANDOM%.txt"
echo %TITLE%: saved at %DATE% %TIME%> "%FILE%"
powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show($env:TITLE + ' is a LaunchPlay demo game. Progress saved to ' + $env:FILE, $env:TITLE)"
