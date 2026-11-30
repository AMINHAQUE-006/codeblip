param(
  [string]$Distribution = "CodeBlip",
  [string]$LinuxUser = "classroom"
)
$ErrorActionPreference = "Stop"
$project = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Push-Location (Join-Path $project "extension")
try {
  npm ci
  if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
  npm run package:vsix
  if ($LASTEXITCODE -ne 0) { throw "VSIX packaging failed" }
  $vsix = (Resolve-Path "codeblip-classroom.vsix").Path
  $linuxPath = (wsl -d $Distribution -- wslpath -a $vsix.Replace('\', '/')).Trim()
  if ($LASTEXITCODE -ne 0 -or !$linuxPath) { throw "Could not map the VSIX into WSL" }
  wsl -d $Distribution -u $LinuxUser -- /home/$LinuxUser/.local/bin/code-server --install-extension $linuxPath --force
  if ($LASTEXITCODE -ne 0) { throw "code-server extension installation failed" }
  Write-Host "CodeBlip extension installed. Reload open IDE windows."
} finally { Pop-Location }
