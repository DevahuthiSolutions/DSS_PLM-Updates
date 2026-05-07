@echo off
echo.
echo ╔══════════════════════════════════════════╗
echo ║         DSS PLM — Quick Start            ║
echo ╚══════════════════════════════════════════╝
echo.

echo Installing backend...
cd backend
call npm install --silent
echo Backend installed.

echo Installing frontend...
cd ..\frontend
call npm install --silent
echo Frontend installed.

cd ..

echo.
echo Starting DSS PLM...
echo   Backend  -^>  http://localhost:3001
echo   Frontend -^>  http://localhost:5173
echo   Login: admin@acme.com / admin123
echo.

start "DSS PLM Backend" cmd /k "cd backend && npm run dev"
timeout /t 2 /nobreak >nul
start "DSS PLM Frontend" cmd /k "cd frontend && npm run dev"

echo Both servers started in separate windows.
pause
