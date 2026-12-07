$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
. (Join-Path $repo 'scripts/Showcase.Common.ps1')

function Assert-Equal($Expected, $Actual) {
    if ($Expected -cne $Actual) { throw "Expected '$Expected', got '$Actual'." }
}

function Get-BranchSource([string]$File, [string]$Condition) {
    $tokens = $null
    $errorsFound = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $repo "scripts/$File"), [ref]$tokens, [ref]$errorsFound)
    Assert-Equal 0 $errorsFound.Count
    $clause = $ast.Find({
        param($node)
        $node -is [System.Management.Automation.Language.IfStatementAst] -and
            $node.Clauses[0].Item1.Extent.Text -eq $Condition
    }, $false)
    if ($clause) { $clause.Clauses[0].Item2.Extent.Text }
}

$profileBranch = Get-BranchSource 'Install-Showcase.ps1' '$ConfigureProfile'
if (-not $profileBranch -or $profileBranch -match 'DisableLockWorkstation|ShowcasePolicyKey|Invoke-WithShowcaseUserHive') {
    throw 'Standard profile setup must not attempt the protected policy write.'
}
$policyBranch = Get-BranchSource 'Install-Showcase.ps1' '$ApplyPolicy'
if ($policyBranch -notmatch 'Test-ShowcaseAdministrator' -or
    $policyBranch -notmatch 'Invoke-WithShowcaseUserHive \$manifest\.Sid' -or
    $policyBranch -notmatch "'DisableLockWorkstation' 1 DWord") { throw 'Missing elevated, demo-scoped policy setup.' }
$rollback = Get-Content -LiteralPath (Join-Path $repo 'scripts/Rollback-Showcase.ps1') -Raw
if ($rollback -notmatch 'Invoke-WithShowcaseUserHive \$manifest\.Sid' -or
    $rollback -notmatch 'DeleteValue\(''DisableLockWorkstation'', \$false\)') { throw 'Rollback must remove the policy from the demo hive.' }

# Stub every Windows dependency so the tests never open or mount a real registry hive.
$script:demoSid = 'S-1-5-21-11-22-33-1001'
$script:calls = [Collections.Generic.List[string]]::new()
$script:mode = 'loaded'
function Open-ShowcaseUserHive([string]$Name) {
    if ($Name -eq $script:demoSid) { $script:calls.Add('open-sid') }
    elseif ($Name -match '^StillVoiceShowcase-[0-9a-f]{32}$') { $script:calls.Add('open-mount') }
    else { throw 'Attempt to open an unexpected hive.' }

    if ($script:mode -eq 'loaded' -or $Name -ne $script:demoSid) {
        [pscustomobject]@{ Name = $Name } | Add-Member -MemberType ScriptMethod -Name Dispose -Value {
            $script:calls.Add('dispose')
        } -PassThru
    }
}
function Get-CimInstance([string]$ClassName, [string]$Filter) {
    Assert-Equal 'Win32_UserProfile' $ClassName
    Assert-Equal "SID='$script:demoSid'" $Filter
    $script:calls.Add('profile')
    if ($script:mode -ne 'missing') { [pscustomobject]@{ LocalPath = $repo } }
}
function Test-Path([string]$LiteralPath, [string]$PathType) {
    Assert-Equal (Join-Path $repo 'NTUSER.DAT') $LiteralPath
    Assert-Equal 'Leaf' $PathType
    return $true
}
function Invoke-ShowcaseReg([string]$Operation, [string]$Name, [string]$File) {
    if ($Name -notmatch '^StillVoiceShowcase-[0-9a-f]{32}$') { throw 'Attempt to mount or unload an unexpected hive.' }
    $script:calls.Add($Operation)
    if ($Operation -eq 'load') {
        Assert-Equal (Join-Path $repo 'NTUSER.DAT') $File
        $script:mountName = $Name
    }
    else { Assert-Equal $script:mountName $Name }
    return 0
}

Invoke-WithShowcaseUserHive $demoSid { param($hive) Assert-Equal $demoSid $hive.Name; $script:calls.Add('apply') }
Assert-Equal 'open-sid,apply,dispose' ($calls -join ',')
$calls.Clear()
$script:mode = 'offline'
try {
    Invoke-WithShowcaseUserHive $demoSid { param($hive)
        Assert-Equal $script:mountName $hive.Name
        $script:calls.Add('apply')
        throw 'simulated write failure'
    }
    throw 'expected failure was not propagated'
}
catch { Assert-Equal 'simulated write failure' $_.Exception.Message }
Assert-Equal 'open-sid,profile,load,open-mount,apply,dispose,unload' ($calls -join ',')
$calls.Clear()
$script:mode = 'missing'
Invoke-WithShowcaseUserHive $demoSid { throw 'missing profile was passed to the action' } -AllowMissingProfile
Assert-Equal 'open-sid,profile' ($calls -join ',')
Write-Output 'PASS standard/elevated separation, loaded SID scoping, offline mount cleanup, and rollback with no profile'
