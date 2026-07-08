@echo off
setlocal
pushd "%~dp0.."

echo Restarting backend and admin dev servers...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\restart-apps.ps1"

set EXIT_CODE=%ERRORLEVEL%
echo.
if not "%EXIT_CODE%"=="0" (
  echo Restart failed. Exit code: %EXIT_CODE%
) else (
  echo Restart command finished.
)
echo.
echo You can close this window after checking the messages above.
pause

popd
exit /b %EXIT_CODE%
