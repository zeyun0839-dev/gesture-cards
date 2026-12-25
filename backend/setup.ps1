$ErrorActionPreference = 'Stop'
$backend = $PSScriptRoot
$environment = Join-Path $backend '.venv'
python -m venv $environment
if ($LASTEXITCODE -ne 0) { throw 'Python environment setup failed.' }
$python = Join-Path $environment 'Scripts/python.exe'
& $python -m pip install -r (Join-Path $backend 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
$models = Join-Path $backend 'models'
New-Item -ItemType Directory -Force $models | Out-Null
$modelPath = Join-Path $models 'gesture_recognizer.task'
if (-not (Test-Path -LiteralPath $modelPath)) {
    $modelUrl = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
    Invoke-WebRequest -Uri $modelUrl -OutFile "$modelPath.download"
    Move-Item -LiteralPath "$modelPath.download" -Destination $modelPath -Force
}
