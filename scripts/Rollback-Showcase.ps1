#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess)]
param()
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Showcase.Common.ps1')
$manifest = Get-ShowcaseManifest
$root = Get-ShowcaseRoot
$taskName = Get-ShowcaseTaskName $manifest.Sid

if (-not $PSCmdlet.ShouldProcess($manifest.AccountName, 'Disable the showcase logon task and restore the demo profile')) { return }
if (-not (Test-ShowcaseAdministrator)) {
    if ((Get-CurrentShowcaseSid) -ne $manifest.Sid) {
        throw 'Use elevated Windows PowerShell or run the installed rollback shortcut in the demo account.'
    }
    $installedScript = Join-Path $root 'scripts\Rollback-Showcase.ps1'
    $arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $installedScript + '"'
    $powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $elevated = Start-Process -FilePath $powerShell -ArgumentList $arguments -Verb RunAs -Wait -PassThru
    if ($elevated.ExitCode -ne 0) { throw "Elevated rollback exited with code $($elevated.ExitCode)." }
    Write-Host 'Rollback finished. Sign out and back into the demo account to refresh Explorer preferences.'
    return
}

Assert-ShowcaseDemoTarget $manifest
$task = Get-BoundShowcaseTask $manifest
if ($task -and $task.State -ne 'Disabled') {
    Disable-ScheduledTask -TaskName $taskName -TaskPath '\' | Out-Null
}

function Get-ShowcaseProcesses([string]$Name, [string]$Executable, [string]$Sid) {
    Get-CimInstance Win32_Process -Filter "Name='$Name'" | Where-Object {
        $_.ExecutablePath -eq $Executable -and
        (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid -ErrorAction SilentlyContinue).Sid -eq $Sid
    }
}

$exe = Join-Path $root 'app\StillVoiceWorkspace.exe'
$bridge = Join-Path $root 'app\resources\sysbridge\SysBridge.exe'
$sidOption = '(?:^|[\s"])--demo-sid=' + [regex]::Escape($manifest.Sid) + '(?:$|[\s"])'
$overlays = Get-ShowcaseProcesses 'StillVoiceWorkspace.exe' $exe $manifest.Sid | Where-Object {
    $_.CommandLine -match '(?:^|[\s"])--mode=overlay(?:$|[\s"])' -and $_.CommandLine -match $sidOption -and
    $_.CommandLine -notmatch '(?:^|[\s"])--type='
}
foreach ($overlay in $overlays) {
    $running = Get-Process -Id $overlay.ProcessId -ErrorAction SilentlyContinue
    if (-not $running) { continue }
    try {
        if ($running.Path -ne $exe -or [Math]::Abs(($running.StartTime.ToUniversalTime() - $overlay.CreationDate.ToUniversalTime()).TotalSeconds) -gt 1) { continue }
        # Keep the process handle pinned so a recycled PID cannot target another process.
        $null = $running.Handle
        if (-not ($running.CloseMainWindow() -and $running.WaitForExit(7000)) -and -not $running.HasExited) {
            $running.Kill()
            if (-not $running.WaitForExit(7000)) { Write-Warning 'The overlay process has not exited yet.' }
        }
    }
    catch [InvalidOperationException] { if (-not $running.HasExited) { throw } }
    finally { $running.Dispose() }
}

# The sidecar and its independent watchdog restore the saved monitor work area and taskbar
# visibility in the demo session when Electron closes, including across a disconnected session.
$deadline = [DateTime]::UtcNow.AddSeconds(15)
do {
    $recovery = @(Get-ShowcaseProcesses 'SysBridge.exe' $bridge $manifest.Sid)
    if (-not $recovery.Count) { break }
    Start-Sleep -Milliseconds 250
} while ([DateTime]::UtcNow -lt $deadline)
if ($recovery.Count) { Write-Warning 'Recovery is still active. Use Ctrl+Alt+Delete to sign out of the demo session if Explorer stays hidden.' }

Invoke-WithShowcaseUserHive $manifest.Sid {
    param($hive)
    $policy = $hive.OpenSubKey($script:ShowcasePolicyKey, $true)
    try { if ($policy) { $policy.DeleteValue('DisableLockWorkstation', $false) } }
    finally { if ($policy) { $policy.Dispose() } }

    Set-ShowcaseRegistryValue $hive $script:ShowcaseProfileKey 'Prepared' 0 DWord
    Set-ShowcaseRegistryValue $hive $script:ShowcaseExplorerKey 'HideIcons' 0 DWord
    Restore-ShowcaseWallpaper $hive
} -AllowMissingProfile
Write-Host 'Rollback complete. Sign out and back into the demo account to refresh the wallpaper and desktop icons.'
Write-Host 'If you enabled Sysinternals Autologon separately, open Autologon64.exe and select Disable.'
