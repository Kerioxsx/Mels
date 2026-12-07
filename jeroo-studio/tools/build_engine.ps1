# Build the Python engine as a single-file sidecar for the installer
# (docs/RELEASE.md). Run from anywhere; needs Python 3.12+.
$ErrorActionPreference = "Stop"
Push-Location "$PSScriptRoot/../engine"
python -m pip install --upgrade pyinstaller
python -m pip install -e ".[pdf,llm]"
pyinstaller --noconfirm --onefile --name jeroo-engine --paths . `
  --collect-submodules jeroo_engine --collect-all rapidocr_onnxruntime `
  ../tools/engine_entry.py
$dest = "../src-tauri/binaries/jeroo-engine-x86_64-pc-windows-msvc.exe"
Copy-Item dist/jeroo-engine.exe $dest -Force
# Smoke test: the frozen engine answers a ping.
'{"jsonrpc":"2.0","id":1,"method":"engine.ping","params":{}}' | & $dest | Select-Object -First 1
Pop-Location
Write-Host "Engine copied to src-tauri/binaries"
