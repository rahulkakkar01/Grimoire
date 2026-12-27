@echo off
rem Sets up Grimoire the first time and after updates, then starts it at http://127.0.0.1:8000
cd /d "%~dp0"

if not exist .env (
  copy .env.example .env >nul
  echo Created .env. Add your Google Gemini or Anthropic API key to it, then run start.cmd again.
  exit /b 1
)

if not exist .venv\Scripts\python.exe (
  python -m venv .venv || exit /b 1
)
rem Updates can need new packages.
.venv\Scripts\python -c "import fastapi, pypdfium2, PIL" 2>nul || .venv\Scripts\python -m pip install -r server\requirements.txt || exit /b 1

if not exist web\dist\index.html (
  pushd web
  call npm install || exit /b 1
  call npm run build || exit /b 1
  popd
)

echo Grimoire is at http://127.0.0.1:8000  (press Ctrl+C to stop)
.venv\Scripts\python -m uvicorn app:app --app-dir server --port 8000