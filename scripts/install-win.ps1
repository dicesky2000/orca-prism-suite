[CmdletBinding()]
param(
  [string]$InstallDir = "",
  [string]$AppSupportDir = "",
  [string]$OrcaExe = "",
  [switch]$NoAutostart,
  [switch]$NoStart,
  [switch]$BootstrapOnly
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ((Test-Path (Join-Path $ScriptDir "OrcaPrism.exe")) -and (Test-Path (Join-Path $ScriptDir "runtime\bin\orca-prism.mjs"))) {
  $SourceAppDir = $ScriptDir
  $SourceRuntimeDir = Join-Path $ScriptDir "runtime"
} else {
  $RepoRoot = Split-Path -Parent $ScriptDir
  $SourceAppDir = $null
  $SourceRuntimeDir = $RepoRoot
}

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
  if (-not [string]::IsNullOrWhiteSpace($env:ORCA_PRISM_WIN_APP_DIR)) {
    $InstallDir = $env:ORCA_PRISM_WIN_APP_DIR
  } else {
    $InstallDir = Join-Path $env:LOCALAPPDATA "Orca Prism"
  }
}
if ([string]::IsNullOrWhiteSpace($AppSupportDir)) {
  if (-not [string]::IsNullOrWhiteSpace($env:ORCA_PRISM_APP_SUPPORT)) {
    $AppSupportDir = $env:ORCA_PRISM_APP_SUPPORT
  } elseif (-not [string]::IsNullOrWhiteSpace($env:ORCA_PRISM_HOME)) {
    $AppSupportDir = $env:ORCA_PRISM_HOME
  } else {
    $AppSupportDir = Join-Path $env:APPDATA "orca-prism"
  }
}

if (Test-Path (Join-Path $InstallDir "Orca.exe")) {
  throw "Refusing to install into directory containing host Orca.exe: $InstallDir"
}

Write-Host "==> Installing Orca Prism runtime into: $AppSupportDir"
New-Item -ItemType Directory -Force -Path $AppSupportDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $AppSupportDir "themes") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $AppSupportDir "icons") | Out-Null

foreach ($dirName in @("bin", "src", "vendor")) {
  $srcPath = Join-Path $SourceRuntimeDir $dirName
  $dstPath = Join-Path $AppSupportDir $dirName
  if (-not (Test-Path $srcPath)) {
    throw "Missing runtime directory: $srcPath"
  }
  if (Test-Path $dstPath) {
    Remove-Item -LiteralPath $dstPath -Recurse -Force
  }
  Copy-Item -LiteralPath $srcPath -Destination $dstPath -Recurse -Force
}

foreach ($fileName in @("package.json", "LICENSE", "NOTICE")) {
  $srcFile = Join-Path $SourceRuntimeDir $fileName
  if (Test-Path $srcFile) {
    Copy-Item -LiteralPath $srcFile -Destination (Join-Path $AppSupportDir $fileName) -Force
  }
}

$VerFile = Join-Path $SourceRuntimeDir "VERSION"
if (Test-Path $VerFile) {
  Copy-Item -LiteralPath $VerFile -Destination (Join-Path $AppSupportDir ".runtime-version") -Force
} else {
  $PkgJson = Get-Content -Raw -LiteralPath (Join-Path $AppSupportDir "package.json") | ConvertFrom-Json
  if ($PkgJson.version) {
    [System.IO.File]::WriteAllText((Join-Path $AppSupportDir ".runtime-version"), "$($PkgJson.version)`n", [System.Text.UTF8Encoding]::new($false))
  }
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
if ($SourceAppDir) {
  Write-Host "==> Installing OrcaPrism.exe into: $InstallDir"
  Copy-Item -LiteralPath (Join-Path $SourceAppDir "OrcaPrism.exe") -Destination (Join-Path $InstallDir "OrcaPrism.exe") -Force
  $DstRuntime = Join-Path $InstallDir "runtime"
  if (Test-Path $DstRuntime) { Remove-Item -LiteralPath $DstRuntime -Recurse -Force }
  Copy-Item -LiteralPath $SourceRuntimeDir -Destination $DstRuntime -Recurse -Force
  foreach ($helper in @("uninstall-win.ps1", "install-win.ps1", "README-Windows.txt")) {
    $hp = Join-Path $SourceAppDir $helper
    if (Test-Path $hp) {
      Copy-Item -LiteralPath $hp -Destination (Join-Path $InstallDir $helper) -Force
    }
  }
} else {
  $DistExe = Join-Path $SourceRuntimeDir "dist\Orca-Prism-Windows\OrcaPrism.exe"
  if (Test-Path $DistExe) {
    Copy-Item -LiteralPath $DistExe -Destination (Join-Path $InstallDir "OrcaPrism.exe") -Force
  }
  $DstRuntime = Join-Path $InstallDir "runtime"
  New-Item -ItemType Directory -Force -Path $DstRuntime | Out-Null
  foreach ($d in @("bin", "src", "vendor", "launcher", "assets")) {
    $sd = Join-Path $SourceRuntimeDir $d
    if (Test-Path $sd) {
      $dd = Join-Path $DstRuntime $d
      if (Test-Path $dd) { Remove-Item -LiteralPath $dd -Recurse -Force }
      Copy-Item -LiteralPath $sd -Destination $dd -Recurse -Force
    }
  }
  foreach ($f in @("package.json", "LICENSE", "NOTICE")) {
    $sf = Join-Path $SourceRuntimeDir $f
    if (Test-Path $sf) { Copy-Item -LiteralPath $sf -Destination (Join-Path $DstRuntime $f) -Force }
  }
  Copy-Item -LiteralPath (Join-Path $ScriptDir "uninstall-win.ps1") -Destination (Join-Path $InstallDir "uninstall-win.ps1") -Force
}

$ConfigPath = Join-Path $AppSupportDir "config.json"
if (-not (Test-Path $ConfigPath)) {
  $DefaultCfg = @{
    theme = "obsidian"
    palette = "obsidian"
    motionLevel = "ultra"
    performanceMode = "balanced"
    ambientIntensity = 1
    accentTone = "follow"
    homeRipple = $true
    prismRim = $true
    convAura = $true
    mascot = "crab"
    smoothCaret = $true
    streamFade = $true
    glassmorphism = $true
    hideVideoWallpaper = $true
    contextVial = $true
    effortSlider = $true
    streamTelemetry = $true
    clickRipple = $true
    usageComponent = $true
  }
  if (-not [string]::IsNullOrWhiteSpace($OrcaExe)) {
    $DefaultCfg["orcaExePath"] = $OrcaExe
  }
  $cfgJson = ($DefaultCfg | ConvertTo-Json -Depth 4) + "`n"
  [System.IO.File]::WriteAllText($ConfigPath, $cfgJson, [System.Text.UTF8Encoding]::new($false))
  Write-Host "==> Wrote default config: $ConfigPath"
} else {
  Write-Host "==> Preserved existing config: $ConfigPath"
}

$ActiveTheme = "obsidian"
try {
  $ParsedCfg = Get-Content -Raw -LiteralPath $ConfigPath | ConvertFrom-Json
  if ($ParsedCfg.theme -and ($ParsedCfg.theme -match '^[a-z0-9][a-z0-9_-]{0,47}$')) {
    $ActiveTheme = $ParsedCfg.theme
  }
} catch {}

Add-Type -AssemblyName System.Drawing
function Convert-PngToIco {
  param([string]$PngPath, [string]$IcoPath)
  $srcImg = [System.Drawing.Image]::FromFile($PngPath)
  try {
    if ($srcImg.Width -le 256 -and $srcImg.Height -le 256) {
      $pngBytes = [System.IO.File]::ReadAllBytes($PngPath)
      $w = $srcImg.Width
      $h = $srcImg.Height
    } else {
      $bmp = New-Object System.Drawing.Bitmap(256, 256)
      try {
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.DrawImage($srcImg, 0, 0, 256, 256)
        $g.Dispose()
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $pngBytes = $ms.ToArray()
        $ms.Dispose()
        $w = 256
        $h = 256
      } finally {
        $bmp.Dispose()
      }
    }
  } finally {
    $srcImg.Dispose()
  }

  $fs = [System.IO.File]::Create($IcoPath)
  $bw = New-Object System.IO.BinaryWriter($fs)
  try {
    $bw.Write([UInt16]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]1)
    $bw.Write([Byte]($(if ($w -eq 256) { 0 } else { $w })))
    $bw.Write([Byte]($(if ($h -eq 256) { 0 } else { $h })))
    $bw.Write([Byte]0)
    $bw.Write([Byte]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]32)
    $bw.Write([UInt32]$pngBytes.Length)
    $bw.Write([UInt32]22)
    $bw.Write($pngBytes)
  } finally {
    $bw.Dispose()
    $fs.Dispose()
  }
}

$IconsSrcDir = Join-Path $AppSupportDir "src\themes\assets\icons"
$IconsOutDir = Join-Path $AppSupportDir "icons"
if (Test-Path $IconsSrcDir) {
  Get-ChildItem -LiteralPath $IconsSrcDir -Filter "*.png" | Where-Object { $_.Name -notlike "*-thumb.png" } | ForEach-Object {
    $destPng = Join-Path $IconsOutDir $_.Name
    Copy-Item -LiteralPath $_.FullName -Destination $destPng -Force
    $icoName = [System.IO.Path]::GetFileNameWithoutExtension($_.Name) + ".ico"
    Convert-PngToIco -PngPath $destPng -IcoPath (Join-Path $IconsOutDir $icoName)
  }
}

$ActivePng = Join-Path $IconsOutDir "$ActiveTheme.png"
if (-not (Test-Path $ActivePng)) { $ActivePng = Join-Path $IconsOutDir "obsidian.png" }
if (Test-Path $ActivePng) {
  Copy-Item -LiteralPath $ActivePng -Destination (Join-Path $IconsOutDir "current.png") -Force
}
$ActiveIco = Join-Path $IconsOutDir "$ActiveTheme.ico"
if (-not (Test-Path $ActiveIco)) { $ActiveIco = Join-Path $IconsOutDir "obsidian.ico" }
if (Test-Path $ActiveIco) {
  Copy-Item -LiteralPath $ActiveIco -Destination (Join-Path $IconsOutDir "current.ico") -Force
}

$ExeDest = Join-Path $InstallDir "OrcaPrism.exe"
if (Test-Path $ExeDest) {
  $WshShell = New-Object -ComObject WScript.Shell
  $DesktopDir = [Environment]::GetFolderPath("Desktop")
  $StartMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
  New-Item -ItemType Directory -Force -Path $StartMenuDir | Out-Null
  foreach ($lnkPath in @((Join-Path $DesktopDir "Orca Prism.lnk"), (Join-Path $StartMenuDir "Orca Prism.lnk"))) {
    $sc = $WshShell.CreateShortcut($lnkPath)
    $sc.TargetPath = $ExeDest
    $sc.WorkingDirectory = $InstallDir
    $sc.Description = "Orca Prism Suite"
    if (Test-Path $ActiveIco) {
      $sc.IconLocation = "$ActiveIco,0"
    }
    $sc.Save()
  }

  if (-not $NoAutostart -and $env:ORCA_PRISM_NO_AUTOSTART -ne "1") {
    $RunKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
    if (-not (Test-Path $RunKey)) { New-Item -Path $RunKey -Force | Out-Null }
    Set-ItemProperty -Path $RunKey -Name "OrcaPrismDaemon" -Value "`"$ExeDest`" --daemon-only"
  }

  if (-not $NoStart -and -not $BootstrapOnly) {
    Start-Process -FilePath $ExeDest -ArgumentList "--daemon-only" -WindowStyle Hidden
  }
}

Write-Host ""
Write-Host "Orca Prism Suite installed cleanly (zero changes to Orca.exe)."
Write-Host "Launch Orca via `"$ExeDest`" (or Desktop/Start Menu shortcut 'Orca Prism')."
