$invokeRestMethodParameters = (Get-Command Invoke-RestMethod -CommandType Cmdlet -ErrorAction Stop).Parameters
$workflowCalls = @{
  'release and asset list GET' = @('Method', 'Uri', 'Headers')
  'tag ref GET' = @('Method', 'Uri', 'Headers', 'SkipHttpErrorCheck')
  'asset upload POST' = @('Method', 'Uri', 'Headers', 'ContentType', 'InFile')
}
foreach ($callName in $workflowCalls.Keys) {
  foreach ($parameterName in $workflowCalls[$callName]) {
    if (-not $invokeRestMethodParameters.ContainsKey($parameterName)) {
      throw "Workflow $callName uses unsupported Invoke-RestMethod parameter '$parameterName'."
    }
  }
}

function Invoke-GitHubResponseFixture {
  param([AllowEmptyCollection()][object]$Response)
  Write-Output -NoEnumerate $Response
}

function Assert-GitHubResponseShape {
  param(
    [string]$Case,
    [AllowEmptyCollection()][object]$Response,
    [int]$ExpectedCount,
    [string]$ExpectedNames
  )
  $items = @((Invoke-GitHubResponseFixture -Response $Response))
  if ($items.Count -ne $ExpectedCount) {
    throw "$Case returned $($items.Count) entries; expected $ExpectedCount."
  }
  $names = @($items | ForEach-Object { [string]$_.name }) -join '|'
  if ($names -cne $ExpectedNames) {
    throw "$Case returned names '$names'; expected '$ExpectedNames'."
  }
}

$empty = [object[]]::new(0)
$first = [pscustomobject]@{ name = 'first' }
$second = [pscustomobject]@{ name = 'second' }
$one = [object[]]::new(1)
$one.SetValue($first, 0)
$two = [object[]]::new(2)
$two.SetValue($first, 0)
$two.SetValue($second, 1)

Assert-GitHubResponseShape -Case 'zero API entries' -Response $empty -ExpectedCount 0 -ExpectedNames ''
Assert-GitHubResponseShape -Case 'one API entry' -Response $one -ExpectedCount 1 -ExpectedNames 'first'
Assert-GitHubResponseShape -Case 'two API entries' -Response $two -ExpectedCount 2 -ExpectedNames 'first|second'

$uploadUrl = 'https://uploads.github.com/repos/smart-tinker/arkita/releases/458875356/assets{?name,label}'
$uploadBase = $uploadUrl -replace '\{\?name,label\}$', ''
$assetName = [Uri]::EscapeDataString('Arkita-0.7.1-rc.1-win-x64-setup.exe')
$uploadUri = "${uploadBase}?name=${assetName}"
$expectedUri = 'https://uploads.github.com/repos/smart-tinker/arkita/releases/458875356/assets?name=Arkita-0.7.1-rc.1-win-x64-setup.exe'
if ($uploadUri -cne $expectedUri) {
  throw "Upload URI '$uploadUri' did not match '$expectedUri'."
}

$env:INSTALLER_NAME = 'Arkita-0.7.1-rc.1-win-x64-setup.exe'
$body = "Installer ${env:INSTALLER_NAME}: 123 bytes, SHA-256 abcdef."
if (-not $body.Contains('Installer Arkita-0.7.1-rc.1-win-x64-setup.exe: 123 bytes, SHA-256 abcdef.')) {
  throw 'Installer name/colon interpolation did not preserve the release body.'
}
$repositoryRoot = Join-Path $PSScriptRoot '..\..'
$manifest = Get-Content -LiteralPath (Join-Path $repositoryRoot 'package.json') -Raw | ConvertFrom-Json
$lockfile = Get-Content -LiteralPath (Join-Path $repositoryRoot 'package-lock.json') -Raw | ConvertFrom-Json -AsHashtable
$lockRoot = $lockfile.packages['']
if ($null -eq $lockRoot -or [string]$lockRoot.name -cne [string]$manifest.name) {
  throw 'The actual package-lock.json root entry did not match package.json.'
}

Write-Output 'PowerShell Invoke-RestMethod parameters, response shape, URI, and body and npm lockfile root checks passed.'

$workflow = Get-Content -LiteralPath (Join-Path $repositoryRoot '.github/workflows/windows-rc-package.yml') -Raw
# Evaluate the workflow's channel checks without building a package or calling GitHub.
$versionGuard = [regex]::Match($workflow, '(?ms)^ {10}\$pattern = switch .*?(?=^ {10}if \(\[string\]\$lock\.version)')
$prereleaseGuard = [regex]::Match($workflow, '(?m)^ {10}\$isPrerelease = [^\r\n]+')
if (-not $versionGuard.Success -or -not $prereleaseGuard.Success) {
  throw 'Package channel checks are missing from the workflow.'
}
$verifyVersion = [scriptblock]::Create($versionGuard.Value)
$verifyPrerelease = [scriptblock]::Create($prereleaseGuard.Value + [Environment]::NewLine + '$isPrerelease')
$versions = @{
  rc = '0.7.1-rc.8'
  stable = '0.7.1'
  alpha = '0.8.0-alpha.1'
}
try {
  foreach ($channel in @('rc', 'stable', 'alpha', 'unsupported')) {
    $env:RELEASE_CHANNEL = $channel
    foreach ($entry in $versions.GetEnumerator()) {
      $version = $entry.Value
      $accepted = $true
      try { & $verifyVersion }
      catch { $accepted = $false }
      if ($accepted -ne ($entry.Key -ceq $channel)) {
        throw "Unexpected version guard result for $channel and $version."
      }
    }
  }
  $env:RELEASE_CHANNEL = 'alpha'
  foreach ($version in @('0.8.0-alpha', '0.8.0-alpha.1.extra', '0.8.0-ALPHA.1')) {
    $rejected = $false
    try { & $verifyVersion }
    catch { $rejected = $true }
    if (-not $rejected) { throw "Invalid alpha version accepted: $version." }
  }
  foreach ($channel in $versions.Keys) {
    $env:RELEASE_CHANNEL = $channel
    if ((& $verifyPrerelease) -ne ($channel -in @('alpha', 'rc'))) {
      throw "Unexpected prerelease policy for $channel."
    }
  }
} finally {
  Remove-Item Env:RELEASE_CHANNEL
}
Write-Output 'Windows package channel checks passed (alpha, rc, stable, and invalid versions).'

# Exercise the asset validator used by the workflow without calling GitHub.
$validator = [regex]::Match($workflow, '(?ms)^ {10}function Get-VerifiedDraftAssets \{.*?^ {10}\}')
if (-not $validator.Success) { throw 'Draft asset validator is missing from the workflow.' }
. ([scriptblock]::Create($validator.Value))

function Invoke-RestMethod {
  param($Method, $Uri, $Headers)
  Write-Output -NoEnumerate $script:response
}

$headers = @{}
$assetUri = 'fixture'
$setup = @{ Name = 'setup.exe'; Size = 10; Hash = 'setup-hash' }
$portable = @{ Name = 'portable.exe'; Size = 20; Hash = 'portable-hash' }
$setupAsset = [pscustomobject]@{ name = 'setup.exe'; size = 10; state = 'uploaded'; digest = 'sha256:setup-hash' }
$portableAsset = [pscustomobject]@{ name = 'portable.exe'; size = 20; state = 'uploaded'; digest = 'sha256:portable-hash' }

function Assert-DraftAssetCase {
  param([object[]]$Assets, [switch]$RequireAll, [switch]$Reject)
  $script:response = $Assets
  $failed = $false
  try { $actual = @(Get-VerifiedDraftAssets -RequireAll:$RequireAll) }
  catch { $failed = $true }
  if ($failed -ne [bool]$Reject -or (-not $failed -and $actual.Count -ne $Assets.Count)) {
    throw 'Unexpected result for the draft asset fixture.'
  }
}
$packages = @($setup)
Assert-DraftAssetCase -Assets @()
Assert-DraftAssetCase -Assets @($setupAsset) -RequireAll
Assert-DraftAssetCase -Assets @($portableAsset) -Reject
$packages = @($setup, $portable)
Assert-DraftAssetCase -Assets @($setupAsset)
Assert-DraftAssetCase -Assets @($portableAsset)
Assert-DraftAssetCase -Assets @($setupAsset) -RequireAll -Reject
Assert-DraftAssetCase -Assets @($setupAsset, $portableAsset) -RequireAll
Assert-DraftAssetCase -Assets @($setupAsset, $setupAsset) -Reject
foreach ($bad in @(
  [pscustomobject]@{ name = 'Portable.exe'; size = 20; state = 'uploaded'; digest = 'sha256:portable-hash' },
  [pscustomobject]@{ name = 'portable.exe'; size = 21; state = 'uploaded'; digest = 'sha256:portable-hash' },
  [pscustomobject]@{ name = 'portable.exe'; size = 20; state = 'starter'; digest = 'sha256:portable-hash' },
  [pscustomobject]@{ name = 'portable.exe'; size = 20; state = 'uploaded'; digest = 'sha256:other' }
)) {
  Assert-DraftAssetCase -Assets @($setupAsset, $bad) -Reject
}
