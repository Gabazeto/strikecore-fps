@echo off
chcp 65001 >nul
title STRIKECORE - Desligar Servidor Multiplayer

echo ==================================================
echo   STRIKECORE FPS - DESLIGANDO SERVIDOR MULTIPLAYER
echo ==================================================
echo.

echo Encerrando tunel HTTPS (STRIKECORE-TUNNEL)...
taskkill /FI "WINDOWTITLE eq STRIKECORE-TUNNEL*" /T /F >nul 2>&1
taskkill /IM cloudflared.exe /F >nul 2>&1

echo Encerrando servidor Node.js (STRIKECORE-SERVER)...
taskkill /FI "WINDOWTITLE eq STRIKECORE-SERVER*" /T /F >nul 2>&1

echo.
echo Servidor e tunel desligados com sucesso! (O jogo NAO foi fechado.)
echo.
pause
