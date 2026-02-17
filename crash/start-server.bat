@echo off
REM start-server.bat — lightweight starter that runs the server (node server.js)
REM Usage: start-server.bat [noinstall] [allowfw]

cd /d "%~dp0"

if /I "%1"=="noinstall" (
  goto skipinstall
)
echo Installing dependencies (this may take a moment)...
npm install || (
  echo.
  echo npm install failed. Press any key to exit.
  pause >nul
  exit /b 1
)

:skipinstall
if /I "%1"=="allowfw" (
  echo Attempting to add Windows Firewall rule to allow TCP port 3000...
  netsh advfirewall firewall add rule name="Crash Shots Dev" dir=in action=allow protocol=TCP localport=3000 profile=Private,Public >nul 2>&1
  if %ERRORLEVEL%==0 (
    echo Firewall rule added successfully.
  ) else (
    echo Could not add firewall rule (you may need to run this script as Administrator).
  )
)

echo Starting server in this window (press Ctrl+C to stop)...
node server.js
pause >nul
necho Server stopped. Press any key to close.
pause >nul
















pause >nul
necho Server stopped. Press any key to close.npm startecho Starting server (npm start)...
n:skipinstall)  exit /b 1  pause >nul  echo npm install failed. Press any key to exit.  echo.npm install || (echo Installing dependencies (this may take a moment)...if "%1"=="noinstall" goto skipinstalln:: optional: skip npm install when calling with `noinstall`