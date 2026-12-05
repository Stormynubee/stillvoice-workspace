[CmdletBinding()]
param([string]$DotnetPath = $env:STILLVOICE_DOTNET)
$ErrorActionPreference = 'Stop'

if (-not $DotnetPath) { $DotnetPath = 'dotnet' }
$project = Split-Path -Parent $PSScriptRoot
$native = Join-Path $project 'resources\sysbridge'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'

Push-Location $project
try {
    & $DotnetPath publish 'SysBridge\SysBridge.csproj' --configuration Release --runtime win-x64 --self-contained true -p:PublishSingleFile=true -p:DebugType=none --source https://api.nuget.org/v3/index.json --output $native
    if ($LASTEXITCODE -ne 0) { throw "SysBridge publish failed (exit $LASTEXITCODE)." }

    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Workspace build failed (exit $LASTEXITCODE)." }

    & '.\node_modules\.bin\electron-forge.cmd' make --platform win32 --arch x64
    if ($LASTEXITCODE -ne 0) { throw "Electron Forge make failed (exit $LASTEXITCODE)." }
}
finally { Pop-Location }
