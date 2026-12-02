@echo off
rem Tonicstream update: downloads the latest version into this folder. Double-click to run.
if exist "%~dp0tonicstream-update.ps1" goto run
rem tonicstream-update.ps1 is not next to this file: explain in Korean (plain text, UTF-8) instead of PowerShell's file-not-found error.
chcp 65001 >nul
title Tonicstream 업데이트
echo.
echo  업데이트 파일을 확장 폴더 밖에서 실행했습니다.
echo  지금 실행한 위치: %~dp0
echo.
echo  업데이트는 브라우저에 설치된 Tonicstream 폴더 안의 Tonicstream-update.cmd로 해야 합니다.
echo  ZIP 안, 브라우저 다운로드 목록, 다른 곳에 복사한 파일에서는 실행되지 않습니다.
echo.
echo  폴더 찾는 법: 주소창에 edge://extensions (Chrome은 chrome://extensions) 입력
echo               - Tonicstream의 [세부 정보] - [원본]에 적힌 폴더를 열고 Tonicstream-update.cmd 더블클릭
echo.
echo  처음 설치하는 것이라면: ZIP을 새 Tonicstream 폴더에 모두 압축 푼 뒤 안내대로 설치하세요.
echo  자세한 안내: https://stream.plustonic.com/#install
echo.
pause
exit /b 1
:run
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tonicstream-update.ps1" & exit /b
