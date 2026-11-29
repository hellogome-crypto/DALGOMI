@echo off
chcp 65001 >nul
set "OS1=%USERPROFILE%\Documents\dalgomi_os"
set "OS2=%USERPROFILE%\OneDrive\Documents\dalgomi_os"
set "OS3=%USERPROFILE%\OneDrive\문서\dalgomi_os"
set "OSDIR="
if exist "%OS1%" set "OSDIR=%OS1%"
if not defined OSDIR if exist "%OS2%" set "OSDIR=%OS2%"
if not defined OSDIR if exist "%OS3%" set "OSDIR=%OS3%"
if not defined OSDIR (
  echo dalgomi_os 폴더를 못 찾았어요. 이 창을 캡처해서 Claude에게 보내 주세요.
  pause
  exit /b
)
cd /d "%OSDIR%"
where claude >nul 2>&1
if errorlevel 1 (
  echo Claude Code가 설치돼 있지 않아요. 아래 명령으로 설치한 뒤 다시 실행해 주세요.
  echo winget install Anthropic.ClaudeCode
  pause
  exit /b
)
tasklist | find /i "CapCut.exe" >nul && echo [알림] 캡컷이 켜져 있어요. 초안을 넣기 전에 캡컷을 꺼 주세요.
echo 이 창을 켜 둔 동안 휴대폰·웹의 Claude 대화에서 이 폴더를 쓸 수 있어요. 끝나면 창을 닫으세요.
claude remote-control
pause
