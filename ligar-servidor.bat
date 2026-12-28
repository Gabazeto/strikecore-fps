@echo off
chcp 65001 >nul
title STRIKECORE - Ligar Servidor Multiplayer

echo ==================================================
echo   STRIKECORE FPS - SERVIDOR MULTIPLAYER EXTERNO
echo ==================================================
echo.

cd /d "%~dp0"

echo [1/2] Iniciando servidor Node.js (porta 3000)...
start "STRIKECORE-SERVER" cmd /k "cd /d ""%~dp0"" && title STRIKECORE-SERVER && node server/server.js"

timeout /t 2 /nobreak >nul

echo [2/2] Abrindo tunel HTTPS GRATIS (sem instalar nada)...
echo      Copie o link https://xxxx.app.lhr.life (ou .lhr.life) que aparecer na janela do tunel!
start "STRIKECORE-TUNNEL" cmd /k "title STRIKECORE-TUNNEL && ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:127.0.0.1:3000 nokey@localhost.run"

echo.
echo Pronto!
echo - No jogo: MULTIPLAYER -> cole o link https://... -> CONECTAR
echo - Para desligar tudo depois: execute desligar-servidor.bat
echo.
pause
