@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo ==============================================
echo   달고미OS (Blogauto Naver + Tistory) 설치
echo ==============================================

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js가 없습니다. winget으로 설치합니다...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  echo [!] 설치 후 이 창을 닫고 install-windows.bat 을 다시 실행하세요.
  pause & exit /b 0
)

if not exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" if not exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" (
  echo [!] Google Chrome이 없습니다. 설치합니다...
  winget install -e --id Google.Chrome --accept-source-agreements --accept-package-agreements
)

where codex.cmd >nul 2>nul
if errorlevel 1 (
  echo [i] Codex CLI 설치...
  call npm install -g @openai/codex
)

echo [i] 의존성 설치...
call npm install || (echo [x] npm install 실패 & pause & exit /b 1)

echo [i] 구조 검사...
call npm run check || (echo [x] check 실패 & pause & exit /b 1)

echo.
echo [완료] 처음 1회: 터미널에서 codex 실행 후 ChatGPT 계정으로 로그인하세요.
echo 실행: start-dalgomi.bat
pause
