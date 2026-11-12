# Shared definitions. Dot-sourcing this file does not modify Windows.
$script:ShowcaseVersion = '0.7.0'
$script:ShowcaseProfileKey = 'Software\StillVoice\Showcase'
$script:ShowcaseDesktopKey = 'Control Panel\Desktop'
$script:ShowcaseColorsKey = 'Control Panel\Colors'
$script:ShowcaseExplorerKey = 'Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced'
$script:ShowcasePolicyKey = 'Software\Microsoft\Windows\CurrentVersion\Policies\System'

function Get-ShowcaseRoot {
    Join-Path ([Environment]::GetFolderPath('ProgramFiles')) "StillVoice Showcase\$script:ShowcaseVersion"
}

function Get-CurrentShowcaseSid {
    [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
}

function Test-ShowcaseAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-ShowcaseTaskName([string]$Sid) {
    if ($Sid -notmatch '^S-1-5-21-(\d{1,10}-){3}\d{1,10}$') { throw 'Invalid local account SID.' }
    "StillVoice-Showcase-$Sid"
}

function Get-ShowcaseManifest {
    $root = Get-ShowcaseRoot
    $manifest = Get-Content -LiteralPath (Join-Path $root 'deployment.json') -Raw | ConvertFrom-Json
    if ($manifest.Version -ne $script:ShowcaseVersion -or $manifest.AccountName -notmatch '^[A-Za-z0-9][A-Za-z0-9_.-]{0,19}$') {
        throw 'The installed showcase manifest is invalid.'
    }
    $null = Get-ShowcaseTaskName $manifest.Sid
    $manifest
}

function Set-ShowcaseRegistryValue($Hive, [string]$Path, [string]$Name, $Value,
    [Microsoft.Win32.RegistryValueKind]$Kind = [Microsoft.Win32.RegistryValueKind]::String) {
    $key = $Hive.CreateSubKey($Path)
    try { $key.SetValue($Name, $Value, $Kind) }
    finally { $key.Dispose() }
}

function Assert-ShowcaseDemoTarget($Manifest) {
    $user = Get-LocalUser -Name $Manifest.AccountName
    if ($user.PrincipalSource -ne 'Local' -or $user.SID.Value -ne $Manifest.Sid -or
        $Manifest.Sid -eq (Get-CurrentShowcaseSid)) {
        throw 'The deployment is not bound to a separate local demo account.'
    }
}

function Open-ShowcaseUserHive([string]$Name) {
    [Microsoft.Win32.Registry]::Users.OpenSubKey($Name, $true)
}

function Invoke-ShowcaseReg([ValidateSet('load', 'unload')][string]$Operation, [string]$Name, [string]$File) {
    $reg = Join-Path $env:SystemRoot 'System32\reg.exe'
    $arguments = @($Operation, "HKU\$Name")
    if ($Operation -eq 'load') { $arguments += $File }
    & $reg @arguments | Out-Null
    $LASTEXITCODE
}

# Call from an elevated script after validating the installed demo account.
function Invoke-WithShowcaseUserHive([string]$Sid, [scriptblock]$Action, [switch]$AllowMissingProfile) {
    $null = Get-ShowcaseTaskName $Sid
    $mount = $null
    $hive = Open-ShowcaseUserHive $Sid
    try {
        if (-not $hive) {
            $profile = Get-CimInstance Win32_UserProfile -Filter "SID='$Sid'"
            if (-not $profile) {
                if ($AllowMissingProfile) { return }
                throw 'The demo profile does not exist yet. Sign into the demo account once, then retry in elevated PowerShell.'
            }
            $ntuser = Join-Path $profile.LocalPath 'NTUSER.DAT'
            if (-not (Test-Path -LiteralPath $ntuser -PathType Leaf)) { throw 'The demo account profile hive is unavailable.' }
            $candidate = 'StillVoiceShowcase-' + [Guid]::NewGuid().ToString('N')
            if ((Invoke-ShowcaseReg load $candidate $ntuser) -eq 0) {
                $mount = $candidate
                $hive = Open-ShowcaseUserHive $mount
                if (-not $hive) { throw 'Could not open the mounted demo profile.' }
            }
            else {
                # The profile may have become active between the first open and reg load.
                $hive = Open-ShowcaseUserHive $Sid
                if (-not $hive) { throw 'Could not mount the demo profile. Sign into that account once, then retry elevated.' }
            }
        }
        & $Action $hive
    }
    finally {
        try { if ($hive) { $hive.Dispose() } }
        finally {
            if ($mount -and (Invoke-ShowcaseReg unload $mount) -ne 0) {
                throw "Windows could not unload the temporary showcase hive HKU\$mount."
            }
        }
    }
}

function Save-ShowcaseWallpaper($Hive) {
    $previous = @(
        @{ Path = $script:ShowcaseDesktopKey; Name = 'Wallpaper' }
        @{ Path = $script:ShowcaseDesktopKey; Name = 'WallpaperStyle' }
        @{ Path = $script:ShowcaseDesktopKey; Name = 'TileWallpaper' }
        @{ Path = $script:ShowcaseColorsKey; Name = 'Background' }
    )
    foreach ($value in $previous) {
        $key = $Hive.OpenSubKey($value.Path)
        try {
            $value.Exists = $null -ne $key -and $key.GetValueNames() -contains $value.Name
            if ($value.Exists) {
                $value.Value = $key.GetValue($value.Name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
                $value.Kind = [int]$key.GetValueKind($value.Name)
            }
        }
        finally { if ($key) { $key.Dispose() } }
    }
    Set-ShowcaseRegistryValue $Hive $script:ShowcaseProfileKey 'WallpaperBackup' ($previous | ConvertTo-Json -Compress)
}

function Get-ShowcaseProfileValue($Hive, [string]$Name) {
    $key = $Hive.OpenSubKey($script:ShowcaseProfileKey)
    try { if ($key) { $key.GetValue($Name) } }
    finally { if ($key) { $key.Dispose() } }
}

function Restore-ShowcaseWallpaper($Hive) {
    $backup = Get-ShowcaseProfileValue $Hive 'WallpaperBackup'
    if (-not $backup) { return }
    $values = $backup | ConvertFrom-Json
    $allowed = @("$script:ShowcaseDesktopKey|Wallpaper", "$script:ShowcaseDesktopKey|WallpaperStyle",
        "$script:ShowcaseDesktopKey|TileWallpaper", "$script:ShowcaseColorsKey|Background")
    foreach ($value in $values) {
        if ($allowed -notcontains "$($value.Path)|$($value.Name)") { throw 'Invalid wallpaper backup entry.' }
        $key = $Hive.CreateSubKey($value.Path)
        try {
            if ($value.Exists) { $key.SetValue($value.Name, $value.Value, [Microsoft.Win32.RegistryValueKind][int]$value.Kind) }
            else { $key.DeleteValue($value.Name, $false) }
        }
        finally { $key.Dispose() }
    }
    $state = $Hive.OpenSubKey($script:ShowcaseProfileKey, $true)
    try { $state.DeleteValue('WallpaperBackup', $false) }
    finally { $state.Dispose() }
}

function Get-BoundShowcaseTask($Manifest) {
    $name = Get-ShowcaseTaskName $Manifest.Sid
    $task = Get-ScheduledTask -TaskName $name -TaskPath '\' -ErrorAction SilentlyContinue
    if ($task -and $task.Principal.UserId -notin @($Manifest.Sid, "$env:COMPUTERNAME\$($Manifest.AccountName)", $Manifest.AccountName)) {
        throw "Task $name is not assigned to the demo account."
    }
    $task
}
