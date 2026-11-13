#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess, DefaultParameterSetName = 'Deploy')]
param(
    [Parameter(ParameterSetName = 'Deploy')]
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9_.-]{0,19}$')]
    [string]$AccountName = 'StillVoiceDemo',
    [Parameter(ParameterSetName = 'Deploy')]
    [switch]$CreateAccount,
    [Parameter(ParameterSetName = 'Deploy')]
    [string]$AppDirectory,
    [Parameter(Mandatory, ParameterSetName = 'Profile')]
    [switch]$ConfigureProfile,
    [Parameter(Mandatory, ParameterSetName = 'Policy')]
    [switch]$ApplyPolicy
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Showcase.Common.ps1')
$root = Get-ShowcaseRoot

if ($ApplyPolicy) {
    if (-not (Test-ShowcaseAdministrator)) { throw 'Run ApplyPolicy in elevated 64-bit Windows PowerShell from your original account.' }
    $manifest = Get-ShowcaseManifest
    Assert-ShowcaseDemoTarget $manifest
    if (-not $PSCmdlet.ShouldProcess($manifest.AccountName, 'Set the lock policy in the demo account hive')) { return }
    Invoke-WithShowcaseUserHive $manifest.Sid {
        param($hive)
        Set-ShowcaseRegistryValue $hive $script:ShowcasePolicyKey 'DisableLockWorkstation' 1 DWord
    }
    Write-Host 'Demo lock policy applied. Run ConfigureProfile as the demo user, then sign out and back in.'
    return
}

if ($ConfigureProfile) {
    $manifest = Get-ShowcaseManifest
    if ((Get-CurrentShowcaseSid) -ne $manifest.Sid) { throw 'Run ConfigureProfile while signed in as the designated demo account.' }
    if (-not $PSCmdlet.ShouldProcess($manifest.AccountName, 'Configure the demo account profile and rollback shortcut')) { return }
    $hive = [Microsoft.Win32.Registry]::CurrentUser
    if (-not (Get-ShowcaseProfileValue $hive 'WallpaperBackup')) { Save-ShowcaseWallpaper $hive }
    Set-ShowcaseRegistryValue $hive $script:ShowcaseDesktopKey 'Wallpaper' (Join-Path $root 'Showcase-Black.bmp')
    Set-ShowcaseRegistryValue $hive $script:ShowcaseDesktopKey 'WallpaperStyle' '10'
    Set-ShowcaseRegistryValue $hive $script:ShowcaseDesktopKey 'TileWallpaper' '0'
    Set-ShowcaseRegistryValue $hive $script:ShowcaseColorsKey 'Background' '0 0 0'
    Set-ShowcaseRegistryValue $hive $script:ShowcaseExplorerKey 'HideIcons' 1 DWord

    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in @('DesktopDirectory', 'Programs')) {
        $directory = [Environment]::GetFolderPath($folder)
        if (-not $directory) { throw "The demo account has no $folder folder." }
        $link = $shell.CreateShortcut((Join-Path $directory 'Rollback StillVoice Showcase.lnk'))
        $link.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $link.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $root 'scripts\Rollback-Showcase.ps1') + '"'
        $link.WorkingDirectory = $root
        $link.Save()
    }
    Set-ShowcaseRegistryValue $hive $script:ShowcaseProfileKey 'Prepared' 1 DWord
    Write-Host 'Demo profile ready. Sign out, then sign in again to launch StillVoice overlay.'
    return
}

if (-not $AppDirectory) {
    $parent = Split-Path -Parent $PSScriptRoot
    $bundle = Join-Path $parent 'app'
    $AppDirectory = if (Test-Path -LiteralPath $bundle -PathType Container) { $bundle }
        else { Join-Path $parent 'out\v0.7.0\StillVoice Workspace-win32-x64' }
}
$source = (Resolve-Path -LiteralPath $AppDirectory).Path
$exe = Get-Item -LiteralPath (Join-Path $source 'StillVoiceWorkspace.exe')
if ($exe.VersionInfo.ProductVersion -ne $script:ShowcaseVersion) { throw 'Supply the unpacked v0.7.0 application folder.' }
foreach ($resource in @('resources\app.asar', 'resources\sysbridge\SysBridge.exe', 'resources\whisper\whisper-cli.exe',
    'resources\whisper\ggml-tiny.en.bin')) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $resource) -PathType Leaf)) { throw "Release is missing $resource." }
}
if (-not $PSCmdlet.ShouldProcess($AccountName, "Deploy $script:ShowcaseVersion and register its demo-only interactive logon task")) { return }
if (-not (Test-ShowcaseAdministrator)) { throw 'Run the deployment step in elevated 64-bit Windows PowerShell.' }

$user = Get-LocalUser -Name $AccountName -ErrorAction SilentlyContinue
if (-not $user) {
    if (-not $CreateAccount) { throw "No local account named $AccountName. Specify -CreateAccount to create it." }
    $password = Read-Host "Password for the new standard account $AccountName" -AsSecureString
    $user = New-LocalUser -Name $AccountName -Password $password -Description 'StillVoice showcase account'
    $group = Get-LocalGroup -SID 'S-1-5-32-545'
    if (-not (Get-LocalGroupMember -Group $group.Name | Where-Object SID -eq $user.SID)) {
        Add-LocalGroupMember -Group $group.Name -Member $user
    }
}
$sid = $user.SID.Value
$taskName = Get-ShowcaseTaskName $sid
if (-not $user.Enabled -or $user.PrincipalSource -ne 'Local' -or $sid -eq (Get-CurrentShowcaseSid) -or
    [int]($sid.Split('-')[-1]) -lt 1000) { throw 'Use a separate enabled standard local account.' }
# Over-the-shoulder elevation may have a different SID from the visible desktop owner.
$sessionId = (Get-Process -Id $PID).SessionId
$desktopOwners = Get-CimInstance Win32_Process -Filter "Name='explorer.exe' AND SessionId=$sessionId" |
    ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid).Sid }
if ($desktopOwners -contains $sid) { throw 'Deploy from the original Windows account and target the separate demo account.' }

$admins = Get-LocalGroup -SID 'S-1-5-32-544'
if (Get-LocalGroupMember -Group $admins.Name | Where-Object SID -eq $user.SID) {
    throw 'The showcase account must not be a member of Administrators.'
}

$manifest = [pscustomobject]@{ AccountName = $user.Name; Sid = $sid; Version = $script:ShowcaseVersion }
$manifestPath = Join-Path $root 'deployment.json'
$previousTask = Get-BoundShowcaseTask $manifest
foreach ($path in @((Split-Path -Parent $root), $root)) {
    if ((Test-Path -LiteralPath $path) -and (Get-Item -LiteralPath $path -Force).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw 'The showcase installation directory must be a real Program Files directory.'
    }
}
if (Test-Path -LiteralPath $manifestPath) {
    $previous = Get-ShowcaseManifest
    if ($previous.Sid -ne $sid) { throw 'This release directory is already bound to another account.' }
}
if ($previousTask -and $previousTask.State -eq 'Running') { throw 'Close the running showcase or roll it back before reinstalling.' }

$app = New-Item -Path (Join-Path $root 'app') -ItemType Directory -Force
$scripts = New-Item -Path (Join-Path $root 'scripts') -ItemType Directory -Force
Copy-Item -LiteralPath (Get-ChildItem -LiteralPath $source -Force).FullName -Destination $app.FullName -Recurse -Force
foreach ($name in @('Showcase.Common.ps1', 'Install-Showcase.ps1', 'Invoke-ShowcaseLogon.ps1', 'Rollback-Showcase.ps1', 'Test-Showcase.ps1')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $scripts.FullName -Force
}

# A 1x1 black, uncompressed 24-bit BMP. WallpaperStyle stretches it to the desktop.
$blackBmp = [byte[]]::new(58)
$blackBmp[0] = 0x42
$blackBmp[1] = 0x4D
$blackBmp[2] = 58
$blackBmp[10] = 54
$blackBmp[14] = 40
$blackBmp[18] = 1
$blackBmp[22] = 1
$blackBmp[26] = 1
$blackBmp[28] = 24
$blackBmp[34] = 4
[IO.File]::WriteAllBytes((Join-Path $root 'Showcase-Black.bmp'), $blackBmp)
$manifest | ConvertTo-Json | Set-Content -LiteralPath $manifestPath -Encoding UTF8

$qualified = "$env:COMPUTERNAME\$($user.Name)"
$powerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $scripts.FullName 'Invoke-ShowcaseLogon.ps1') + '"'
$action = New-ScheduledTaskAction -Execute $powerShell -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $qualified
$principal = New-ScheduledTaskPrincipal -UserId $qualified -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$definition = @{
    TaskName = $taskName; TaskPath = '\'; Action = $action; Trigger = $trigger; Principal = $principal
    Settings = $settings; Description = 'Launch StillVoice from the prepared standard demo account only.'
}
Register-ScheduledTask @definition -Force | Out-Null
Write-Host "Deployment ready at $root. Sign into $AccountName once to create its profile. Run ApplyPolicy elevated from your original account, then ConfigureProfile as $AccountName."
