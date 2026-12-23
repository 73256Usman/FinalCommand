@echo off
"%~dp0python.exe" -B -X utf8 -m pytest %*
exit /b %ERRORLEVEL%

