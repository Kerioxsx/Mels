# Build the Python engine as a single-file sidecar for Tauri (M11 finalises this).
$ErrorActionPreference = "Stop"
Push-Location "$PSScriptRoot/../engine"
python -m pip install pyinstaller
pyinstaller --onefile --name jeroo-engine jeroo_engine/__main__.py
$dest = "../src-tauri/binaries/jeroo-engine-x86_64-pc-windows-msvc.exe"
Copy-Item dist/jeroo-engine.exe $dest -Force
Pop-Location
Write-Host "Engine copied to src-tauri/binaries"
