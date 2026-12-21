param(
  [ValidateSet('senior', 'fast', 'ui-vision', 'deep')]
  [string]$Role = 'senior',

  [Parameter(Mandatory = $true)]
  [string]$TaskFile,

  [string[]]$Files = @(),

  [string[]]$ReadOnlyFiles = @(),

  [switch]$NoTest
)

$ErrorActionPreference = 'Stop'

$RoleModelMap = @{
  'senior'    = 'ollama_chat/muse-glimmer-1.5:latest'
  'ui-vision' = 'ollama_chat/muse-glimmer-1.5:latest'
  'fast'      = 'ollama_chat/qwen3-coder:30b'
  'deep'      = 'ollama_chat/qwen4-35b-unsloth:latest'
}

$Model = $RoleModelMap[$Role]
$OllamaTag = $Model -replace '^ollama_chat/', ''
$OllamaBase = 'http://127.0.0.1:11434'

if (-not (Test-Path $TaskFile)) {
  Write-Error "Task file not found: $TaskFile"
  exit 1
}

# Verify Ollama API is reachable
$TagsResp = $null
try {
  $TagsResp = Invoke-RestMethod -Uri "$OllamaBase/api/tags" -TimeoutSec 5
} catch {
  Write-Error "Ollama server is not reachable at $OllamaBase. Start it with OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0 ollama serve"
  exit 1
}

$InstalledModels = @($TagsResp.models | ForEach-Object { $_.name })
if ($InstalledModels -notcontains $OllamaTag) {
  Write-Error "Model '$OllamaTag' is not installed in Ollama. Installed: $($InstalledModels -join ', ')"
  exit 1
}

$env:OLLAMA_API_BASE = $OllamaBase
$env:PYTHONUTF8 = '1'

$AiderArgs = @(
  '--model', $Model,
  '--message-file', $TaskFile,
  '--no-auto-commits',
  '--no-dirty-commits',
  '--yes-always',
  '--no-stream'
)

if ($NoTest) {
  $AiderArgs += '--no-auto-test'
} else {
  $AiderArgs += @('--test-cmd', 'npm run verify', '--auto-test')
}

foreach ($f in $Files) {
  if ($f) {
    $AiderArgs += @('--file', $f)
  }
}

foreach ($rf in $ReadOnlyFiles) {
  if ($rf) {
    $AiderArgs += @('--read', $rf)
  }
}

Write-Host "=== KapıQR Local Coder ===" -ForegroundColor Cyan
Write-Host "Role  : $Role"
Write-Host "Model : $Model"
Write-Host "Task  : $TaskFile"
Write-Host "Files : $($Files -join ', ')"
if ($ReadOnlyFiles.Count -gt 0) {
  Write-Host "Read  : $($ReadOnlyFiles -join ', ')"
}
Write-Host "==========================" -ForegroundColor Cyan

& aider @AiderArgs
$ExitCode = $LASTEXITCODE

Write-Host "`n--- Exit Code: $ExitCode ---" -ForegroundColor $(if ($ExitCode -eq 0) { 'Green' } else { 'Red' })
git diff --stat

exit $ExitCode
