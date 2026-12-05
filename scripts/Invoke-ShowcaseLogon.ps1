#requires -Version 5.1
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Showcase.Common.ps1')
$manifest = Get-ShowcaseManifest
if ((Get-CurrentShowcaseSid) -ne $manifest.Sid -or (Test-ShowcaseAdministrator)) {
    throw 'The overlay must run under the designated standard demo account.'
}
if ((Get-ShowcaseProfileValue ([Microsoft.Win32.Registry]::CurrentUser) 'Prepared') -ne 1) { return }
$exe = Join-Path (Get-ShowcaseRoot) 'app\StillVoiceWorkspace.exe'
if ((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne $manifest.Version) {
    throw 'The deployed application version does not match the showcase manifest.'
}
$app = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -ArgumentList @('--mode=overlay', "--demo-sid=$($manifest.Sid)") -PassThru
$app.WaitForExit()
