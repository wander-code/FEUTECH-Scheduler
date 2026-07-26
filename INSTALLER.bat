@echo off
setlocal EnableExtensions
title FEU Tech Schedule Optimizer

set "APP_NAME=FEU Tech Schedule Optimizer"
set "APP_SOURCE=%~dp0Schedule_Optimizer.html"
set "INSTALL_DIR=%LOCALAPPDATA%\FEU Tech Schedule Optimizer"
set "APP_TARGET=%INSTALL_DIR%\Schedule_Optimizer.html"
set "POWERSHELL_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"

if not exist "%APP_SOURCE%" (
  echo.
  echo [ERROR] Schedule_Optimizer.html was not found beside this installer.
  echo Keep the BAT and HTML files in the same folder, then try again.
  echo.
  pause
  exit /b 1
)

if not exist "%POWERSHELL_EXE%" (
  echo.
  echo [ERROR] Windows PowerShell is required to create the Desktop shortcut.
  echo You can still open Schedule_Optimizer.html directly in your browser.
  echo.
  pause
  exit /b 1
)

set "DESKTOP_DIR=%USERPROFILE%\Desktop"
if exist "%USERPROFILE%\OneDrive\Desktop" set "DESKTOP_DIR=%USERPROFILE%\OneDrive\Desktop"
if not exist "%DESKTOP_DIR%" (
  echo.
  echo [ERROR] Windows could not locate your Desktop folder.
  echo.
  pause
  exit /b 1
)
set "SHORTCUT_PATH=%DESKTOP_DIR%\%APP_NAME%.lnk"

cls
echo ============================================================
echo              FEU TECH SCHEDULE OPTIMIZER
echo ============================================================
echo Offline schedule planning for 1st Term, SY 2026-2027
echo.

if exist "%APP_TARGET%" goto installed_menu

echo The optimizer is not installed for this Windows account.
echo It will be placed in:
echo   %INSTALL_DIR%
echo.
choice /C YN /N /M "Install it and create a Desktop shortcut? [Y/N] "
if errorlevel 2 exit /b 0
goto install

:installed_menu
echo An installed copy was found.
echo.
echo   [U] Update from the HTML beside this BAT
echo   [L] Launch the installed optimizer
echo   [R] Remove the installed optimizer
echo   [E] Exit
echo.
choice /C ULRE /N /M "Choose an action: "
if errorlevel 4 exit /b 0
if errorlevel 3 goto uninstall
if errorlevel 2 goto launch
goto install

:install
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%" >nul 2>&1
if not exist "%INSTALL_DIR%" (
  echo.
  echo [ERROR] The app folder could not be created.
  echo.
  pause
  exit /b 1
)

copy /Y "%APP_SOURCE%" "%APP_TARGET%" >nul
if errorlevel 1 (
  echo.
  echo [ERROR] The app could not be installed or updated.
  echo.
  pause
  exit /b 1
)

set "FEU_APP_TARGET=%APP_TARGET%"
set "FEU_SHORTCUT_PATH=%SHORTCUT_PATH%"
"%POWERSHELL_EXE%" -NoProfile -Command "$shortcut=(New-Object -ComObject WScript.Shell).CreateShortcut($env:FEU_SHORTCUT_PATH); $shortcut.TargetPath=$env:FEU_APP_TARGET; $shortcut.WorkingDirectory=(Split-Path $env:FEU_APP_TARGET); $shortcut.IconLocation=($env:SystemRoot + '\System32\shell32.dll,220'); $shortcut.Description='Offline FEU Tech schedule planning workspace'; $shortcut.Save()"
if errorlevel 1 (
  echo.
  echo [WARNING] The app was installed, but the Desktop shortcut could not be created.
  echo Installed file:
  echo   %APP_TARGET%
  echo.
  pause
  exit /b 1
)

echo.
echo [SUCCESS] %APP_NAME% is ready.
echo Desktop shortcut:
echo   %SHORTCUT_PATH%
echo.
if defined FEU_INSTALLER_TEST_MODE exit /b 0
start "" "%APP_TARGET%"
exit /b 0

:launch
if not exist "%APP_TARGET%" (
  echo.
  echo [ERROR] The installed HTML file is missing. Run Update to restore it.
  echo.
  pause
  exit /b 1
)
if defined FEU_INSTALLER_TEST_MODE exit /b 0
start "" "%APP_TARGET%"
exit /b 0

:uninstall
echo.
choice /C YN /N /M "Remove the installed app and its Desktop shortcut? [Y/N] "
if errorlevel 2 goto installed_menu

if exist "%APP_TARGET%" del /Q "%APP_TARGET%"
if exist "%SHORTCUT_PATH%" del /Q "%SHORTCUT_PATH%"
rmdir "%INSTALL_DIR%" 2>nul

if exist "%APP_TARGET%" (
  echo.
  echo [ERROR] The installed app could not be removed.
  echo.
  pause
  exit /b 1
)

echo.
echo [SUCCESS] The installed copy and Desktop shortcut were removed.
echo Your downloaded project files were not changed.
echo.
pause
exit /b 0
