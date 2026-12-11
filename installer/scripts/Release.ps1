[CmdletBinding(DefaultParameterSetName = 'Check')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Sign')][string]$Setup,
    [Parameter(Mandatory, ParameterSetName = 'Sign')][string]$SigningThumbprint,
    [Parameter(Mandatory, ParameterSetName = 'Check')][version]$InstalledVersion,
    [Parameter(Mandatory, ParameterSetName = 'Check')][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$SignerSha256,
    [Parameter(ParameterSetName = 'Check')][ValidatePattern('^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$')]
    [string]$Repository = 'linsion07/FileMind',
    [Parameter(ParameterSetName = 'Check')][string]$DownloadDirectory
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security.Cryptography.Pkcs -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.Security -ErrorAction SilentlyContinue

function Get-CertificateHash($Certificate) {
    $hash = [Security.Cryptography.SHA256]::Create()
    try { ([BitConverter]::ToString($hash.ComputeHash($Certificate.RawData))).Replace('-', '') }
    finally { $hash.Dispose() }
}

if ($PSCmdlet.ParameterSetName -eq 'Sign') {
    $Setup = (Resolve-Path -LiteralPath $Setup).Path
    $info = Get-Item -LiteralPath $Setup
    $metadata = Get-Content -LiteralPath "$Setup.json" -Raw | ConvertFrom-Json
    $signature = Get-AuthenticodeSignature -LiteralPath $Setup
    if ($info.Name -ne 'Setup.exe' -or $signature.Status -ne 'Valid' -or
        $signature.SignerCertificate.Thumbprint -ne $SigningThumbprint -or $metadata.authenticode -ne 'Valid' -or
        $metadata.sha256 -ne (Get-FileHash -LiteralPath $Setup).Hash) { throw 'Sign and verify the release Setup.exe with Build.ps1 first.' }
    $folder = $info.DirectoryName
    $manifest = Join-Path $folder 'FileMind-win-x64.json'
    $detached = Join-Path $folder 'FileMind-win-x64.p7s'
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$SigningThumbprint"
    [ordered]@{
        product = 'FileMind'; version = $metadata.version; asset = 'Setup.exe'; architecture = 'x64'
        sha256 = $metadata.sha256; size = $info.Length
    } | ConvertTo-Json | Set-Content -LiteralPath $manifest -Encoding UTF8
    $content = [Security.Cryptography.Pkcs.ContentInfo]::new([IO.File]::ReadAllBytes($manifest))
    $cms = [Security.Cryptography.Pkcs.SignedCms]::new($content, $true)
    $signer = [Security.Cryptography.Pkcs.CmsSigner]::new($cert)
    $signer.DigestAlgorithm = [Security.Cryptography.Oid]::new('2.16.840.1.101.3.4.2.1')
    $cms.ComputeSignature($signer)
    [IO.File]::WriteAllBytes($detached, $cms.Encode())
    Write-Output "Pinned signer certificate SHA-256 $((Get-CertificateHash $cert))"
    Write-Output $Setup,$manifest,$detached
    return
}

# gh handles public and private releases through the caller's existing GitHub authentication.
function GitHub([string[]]$Arguments) {
    $result = & gh @Arguments
    if ($LASTEXITCODE) { throw "GitHub CLI failed with exit code $LASTEXITCODE." }
    $result
}
$release = GitHub @('api', "repos/$Repository/releases/latest") | ConvertFrom-Json
if ($release.draft -or $release.prerelease -or $release.tag_name -notmatch '^v(\d+\.\d+\.\d+)$') {
    throw 'Expected a stable GitHub release tagged vX.Y.Z.'
}
$tagVersion = [version]($release.tag_name.Substring(1))
if ($tagVersion -le $InstalledVersion) {
    [pscustomobject]@{ Status = 'Current'; Version = $InstalledVersion }
    return
}
$temp = Join-Path ([IO.Path]::GetTempPath()) ('FileMindRelease-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    GitHub @('release','download',$release.tag_name,'-R',$Repository,'-D',$temp,
        '-p','FileMind-win-x64.json','-p','FileMind-win-x64.p7s') | Out-Null
    $manifest = Join-Path $temp 'FileMind-win-x64.json'
    $content = [Security.Cryptography.Pkcs.ContentInfo]::new([IO.File]::ReadAllBytes($manifest))
    $cms = [Security.Cryptography.Pkcs.SignedCms]::new($content, $true)
    $cms.Decode([IO.File]::ReadAllBytes((Join-Path $temp 'FileMind-win-x64.p7s')))
    $cms.CheckSignature($true)
    if ($cms.SignerInfos.Count -ne 1 -or (Get-CertificateHash $cms.SignerInfos[0].Certificate) -ne $SignerSha256 -or
        $cms.SignerInfos[0].DigestAlgorithm.Value -ne '2.16.840.1.101.3.4.2.1') { throw 'Release manifest signature does not match the pinned SHA-256 signer.' }
    $metadata = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
    if ($metadata.product -ne 'FileMind' -or $metadata.architecture -ne 'x64' -or $metadata.asset -ne 'Setup.exe' -or
        [version]$metadata.version -ne $tagVersion -or $metadata.sha256 -notmatch '^[0-9a-fA-F]{64}$') {
        throw 'The authenticated manifest does not match this release.'
    }
    if (!$DownloadDirectory) {
        [pscustomobject]@{ Status = 'UpdateAvailable'; Version = $tagVersion }
        return
    }
    GitHub @('release','download',$release.tag_name,'-R',$Repository,'-D',$temp,'-p','Setup.exe') | Out-Null
    $candidate = Join-Path $temp 'Setup.exe'
    $signature = Get-AuthenticodeSignature -LiteralPath $candidate
    if ((Get-Item -LiteralPath $candidate).Length -ne $metadata.size -or (Get-FileHash -LiteralPath $candidate).Hash -ne $metadata.sha256 -or
        $signature.Status -ne 'Valid' -or (Get-CertificateHash $signature.SignerCertificate) -ne $SignerSha256) {
        throw 'Update package integrity or Authenticode verification failed.'
    }
    $destination = Join-Path ((Resolve-Path -LiteralPath $DownloadDirectory).Path) "FileMind-$tagVersion-Setup.exe"
    [IO.File]::Copy($candidate, $destination, $false)
    [pscustomobject]@{ Status = 'VerifiedDownload'; Version = $tagVersion; File = $destination }
}
finally {
    foreach ($name in 'Setup.exe','FileMind-win-x64.json','FileMind-win-x64.p7s') {
        [IO.File]::Delete((Join-Path $temp $name))
    }
    [IO.Directory]::Delete($temp)
}
