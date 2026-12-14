param(
  [ValidateSet('probe', 'launch', 'verify-port')]
  [string]$Action = 'probe',
  [int]$Port = 0
)
$ErrorActionPreference = 'Stop'
$nativeCs = Join-Path $PSScriptRoot 'win-codex-native.cs'

function Emit-Json($obj) {
  $obj | ConvertTo-Json -Depth 5 -Compress
}

try {
  $pkg = Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1
  if (-not $pkg) {
    Emit-Json @{ ok = $false; error = 'codex_not_installed' }
    exit 1
  }
  $app = ($pkg | Get-AppxPackageManifest).Package.Applications.Application | Where-Object { $_.Id -eq 'App' } | Select-Object -First 1
  if (-not $app) {
    Emit-Json @{ ok = $false; error = 'codex_manifest_entry_missing' }
    exit 1
  }

  Add-Type -Path $nativeCs
  [CodexPrismNative]::ConfigureExecutable($app.Executable)

  $family = $pkg.PackageFamilyName
  $appId = '{0}!{1}' -f $family, $app.Id
  $profileDir = [CodexPrismNative]::DefaultBrowserProfile($family)
  $mainCount = [CodexPrismNative]::OfficialMainProcessCount($family)
  $portFile = Join-Path $profileDir 'DevToolsActivePort'
  $detectedPort = 0
  if (Test-Path -LiteralPath $portFile) {
    try {
      $lines = Get-Content -LiteralPath $portFile -ErrorAction Stop
      if ($lines.Count -ge 2) {
        $p = 0
        if ([int]::TryParse($lines[0], [ref]$p) -and [CodexPrismNative]::VerifyPortOwner($p, $family)) {
          $detectedPort = $p
        }
      }
    } catch {}
  }

  if ($Action -eq 'probe') {
    Emit-Json @{
      ok = $true
      installed = $true
      packageFamily = $family
      packageFullName = $pkg.PackageFullName
      version = [string]$pkg.Version
      installLocation = $pkg.InstallLocation
      appId = $appId
      executable = $app.Executable
      profileDir = $profileDir
      portFile = $portFile
      activePort = $detectedPort
      mainProcessCount = $mainCount
      bareCodexRunning = ($mainCount -gt 0 -and $detectedPort -eq 0)
    }
    exit 0
  }

  if ($Action -eq 'verify-port') {
    $verified = ($Port -gt 0) -and [CodexPrismNative]::VerifyPortOwner($Port, $family)
    Emit-Json @{
      ok = $true
      verified = $verified
      packageFamily = $family
      port = $Port
    }
    exit 0
  }

  if ($Action -eq 'launch') {
    if ($mainCount -gt 0 -and $detectedPort -eq 0) {
      # Official Codex is already running without debug port: focus/open it without interrupting user session
      [void][CodexPrismNative]::Launch($appId, '')
      Emit-Json @{
        ok = $true
        action = 'focused_bare'
        bareCodexRunning = $true
        activePort = 0
        packageFamily = $family
        version = [string]$pkg.Version
      }
      exit 0
    }
    $launchArgs = if ($mainCount -eq 0) { [CodexPrismNative]::ThemeArguments } else { '' }
    $pidLaunched = [CodexPrismNative]::Launch($appId, $launchArgs)
    Emit-Json @{
      ok = $true
      action = if ($mainCount -eq 0) { 'launched_with_cdp' } else { 'focused_existing' }
      launchedPid = $pidLaunched
      bareCodexRunning = $false
      activePort = $detectedPort
      packageFamily = $family
      version = [string]$pkg.Version
    }
    exit 0
  }
} catch {
  Emit-Json @{ ok = $false; error = $_.Exception.Message }
  exit 1
}
