$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$TargetTriple = if ($args.Count -ge 1 -and $args[0]) {
  $args[0]
} else {
  "x86_64-pc-windows-msvc"
}

$BinDir = Join-Path $Root "src-tauri\binaries"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

Write-Host "Compilando sidecar backend TRIA con PyInstaller ($TargetTriple)..."

$SpecPath = Join-Path $Root "build\pyinstaller"
$DistPath = Join-Path $Root "build\pyinstaller-dist"
$WorkPath = Join-Path $Root "build\pyinstaller-work"

python -m PyInstaller `
  --noconfirm `
  --clean `
  --onefile `
  --noconsole `
  --name "tria-backend" `
  --specpath $SpecPath `
  --distpath $DistPath `
  --workpath $WorkPath `
  --add-data "$Root\backend\config.yaml;backend" `
  --paths "$Root" `
  --hidden-import "uvicorn.logging" `
  --hidden-import "uvicorn.loops.auto" `
  --hidden-import "uvicorn.protocols.http.auto" `
  --hidden-import "uvicorn.protocols.websockets.auto" `
  --hidden-import "uvicorn.lifespan.on" `
  --hidden-import "multipart" `
  --hidden-import "sqlite3" `
  --collect-all "onnxruntime" `
  "backend\entry.py"

if ($LASTEXITCODE -ne 0) {
  throw "PyInstaller falló con código $LASTEXITCODE"
}

$SourceExe = Join-Path $DistPath "tria-backend.exe"
if (-not (Test-Path $SourceExe)) {
  throw "No se encontró el binario generado en $SourceExe"
}

$DestExe = Join-Path $BinDir "tria-backend-$TargetTriple.exe"
Copy-Item -Path $SourceExe -Destination $DestExe -Force

Write-Host "Sidecar listo en: $DestExe"