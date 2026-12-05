#requires -Version 5.1
[CmdletBinding()]
param(
    [double[]]$SwitchSamplesMs,
    [switch]$TimingOnly
)
$ErrorActionPreference = 'Stop'

function Measure-ShowcaseSwitch([double[]]$Samples) {
    if ($Samples.Count -lt 5) { throw 'Provide at least five switch samples in milliseconds.' }
    if ($Samples.Where({ $_ -le 0 -or [double]::IsNaN($_) -or [double]::IsInfinity($_) }).Count) {
        throw 'Switch samples must be positive finite numbers.'
    }
    $ordered = @($Samples | Sort-Object)
    $count = $ordered.Count
    $middle = [int][Math]::Floor($count / 2)
    $median = if ($count % 2) { $ordered[$middle] } else { ($ordered[$middle - 1] + $ordered[$middle]) / 2 }
    $p95 = $ordered[[int][Math]::Ceiling(0.95 * $count) - 1]
    [pscustomobject]@{
        Samples = $count
        MedianMs = [Math]::Round($median, 1)
        P95Ms = [Math]::Round($p95, 1)
        TargetMs = 2000
        MeetsTarget = $p95 -le 2000
    }
}

if ($TimingOnly) {
    Measure-ShowcaseSwitch $SwitchSamplesMs
    return
}
. (Join-Path $PSScriptRoot 'Showcase.Common.ps1')
$manifest = Get-ShowcaseManifest
if ((Get-CurrentShowcaseSid) -ne $manifest.Sid) { throw 'Run the rehearsal while signed in to the demo account.' }
$exe = Join-Path (Get-ShowcaseRoot) 'app\StillVoiceWorkspace.exe'
if ((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne $manifest.Version) { throw 'Unexpected release version.' }

Write-Host 'Keep this PowerShell window open on the demo account and use a second device or a recording to time account switching.'
Write-Host 'Measure from pressing Ctrl+Alt+Shift+W to the usable Windows account picker. Exclude account selection and password entry.'
Write-Host 'Try at least 5 warm switches (20 preferred for p95), alternating with Quick Settings. Return to the same demo session each time.'
Write-Host 'When panic closes the sidecar, sign out and back in to re-arm the overlay. Run the final rollback from the original account.'
$checks = [ordered]@{
    Startup = 'Did manual demo sign-in show the black splash and a usable dock?'
    Hotkeys = 'Did Win, Alt+Tab/Win+Tab and Win+L open the intended panels with Ctrl+Alt+Delete still available?'
    Interleaving = 'Did a maximized Windows app leave the dock visible and stay in place while you opened Start and Quick Settings?'
    Switching = 'Did both switch controls reach Windows sign-in, and did returning keep the draft, caret and running timer?'
    Panic = 'Did Ctrl+Alt+Shift+Backspace restore Explorer and normal maximize bounds in the demo session?'
    Crash = 'After ending the demo SysBridge process for the rehearsal, did Explorer and its normal work area return?'
}
$observed = [ordered]@{}
foreach ($entry in $checks.GetEnumerator()) {
    $answer = Read-Host "$($entry.Value) [y/n]"
    $observed[$entry.Key] = $answer -match '^(y|yes)$'
}
if (-not $SwitchSamplesMs) {
    $numbers = Read-Host 'Enter the warm switch times in whole milliseconds, separated by spaces'
    $SwitchSamplesMs = @($numbers.Trim() -split '\s+' | ForEach-Object { [double]$_ })
}
[pscustomobject]@{
    Version = $manifest.Version
    Observations = $observed
    WarmSwitch = Measure-ShowcaseSwitch $SwitchSamplesMs
}
