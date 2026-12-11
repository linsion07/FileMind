[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$FileMindRoot,
    [Parameter(Mandatory)][string]$WixBin,
    [string]$ArtifactDirectory = (Join-Path $PSScriptRoot '..\dist'),
    [string]$WorkDirectory,
    [string]$WebView2Installer,
    [switch]$BuildApp,
    [string]$SignTool,
    [string]$SigningThumbprint,
    [switch]$TestBuild
)
$ErrorActionPreference = 'Stop'
$installer = Split-Path $PSScriptRoot
$FileMindRoot = (Resolve-Path -LiteralPath $FileMindRoot).Path
$WixBin = (Resolve-Path -LiteralPath $WixBin).Path
$ArtifactDirectory = [IO.Path]::GetFullPath($ArtifactDirectory)
if (!$WorkDirectory) { $WorkDirectory = Join-Path $ArtifactDirectory '.build' }
$WorkDirectory = [IO.Path]::GetFullPath($WorkDirectory)
New-Item -ItemType Directory -Force $ArtifactDirectory,$WorkDirectory | Out-Null

function Invoke-Checked([string]$Tool, [string[]]$Arguments) {
    & $Tool @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE." }
}
function Get-Hash([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }
function Get-ProductCode([string]$Identity) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $bytes = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Identity))[0..15] }
    finally { $sha.Dispose() }
    $bytes[7] = ($bytes[7] -band 15) -bor 128
    $bytes[8] = ($bytes[8] -band 63) -bor 128
    ([Guid]::new([byte[]]$bytes)).ToString('B').ToUpperInvariant()
}
function Assert-X64([string]$Path) {
    $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($Path))
    try {
        if ($reader.ReadUInt16() -ne 0x5A4D) { throw "Invalid PE: $Path" }
        $reader.BaseStream.Position = 0x3C
        $reader.BaseStream.Position = $reader.ReadUInt32()
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
            throw "A Windows x64 executable is required: $Path"
        }
    } finally { $reader.Dispose() }
}
function Sign-Binary([string]$Path) {
    if (!$SigningThumbprint) { return }
    if (!$SignTool) { throw 'Supply -SignTool with -SigningThumbprint.' }
    Invoke-Checked $SignTool @('sign','/fd','SHA256','/sha1',$SigningThumbprint,'/tr','http://timestamp.digicert.com','/td','SHA256',$Path)
    Invoke-Checked $SignTool @('verify','/pa',$Path)
}

$config = Get-Content -Raw -LiteralPath (Join-Path $FileMindRoot 'src-tauri/tauri.conf.json') | ConvertFrom-Json
$version = [string]$config.version
if ($version -notmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') { throw 'MSI requires an X.Y.Z release version.' }
$parts = [version]$version
if ($parts.Major -gt 255 -or $parts.Minor -gt 255 -or $parts.Build -gt 65535) { throw 'Version exceeds Windows Installer limits.' }
if ($config.identifier -ne 'app.filemind.desktop') { throw 'Unexpected Tauri app identifier. Review its data and upgrade paths.' }
if ($config.bundle.resources -or $config.bundle.externalBin) { throw 'This packager handles the current single-EXE release. Extend the MSI component list before packaging resources or sidecars.' }
$npmVersion = (Get-Content -Raw -LiteralPath (Join-Path $FileMindRoot 'package.json') | ConvertFrom-Json).version
if ($npmVersion -ne $version) { throw 'FileMind package.json and Tauri configuration versions differ.' }
if ($BuildApp) {
    Push-Location $FileMindRoot
    try {
        Invoke-Checked 'npm.cmd' @('ci')
        Invoke-Checked 'npm.cmd' @('run','tauri','build','--','--no-bundle','--target','x86_64-pc-windows-msvc')
    } finally { Pop-Location }
}
$payload = Join-Path $FileMindRoot 'src-tauri/target/x86_64-pc-windows-msvc/release/filemind.exe'
$icon = Join-Path $FileMindRoot 'src-tauri/icons/icon.ico'
$png = Join-Path $FileMindRoot 'src-tauri/icons/128x128.png'
if (!(Test-Path -LiteralPath $payload -PathType Leaf)) { throw 'The FileMind Windows x64 release EXE is missing. Build it with -BuildApp.' }
Assert-X64 $payload
if ((Get-Item -LiteralPath $payload).VersionInfo.ProductVersion -ne $version) { throw 'The release EXE version does not match tauri.conf.json.' }

if (!$WebView2Installer) {
    $WebView2Installer = Join-Path $WorkDirectory 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'
    Invoke-Checked 'curl.exe' @('--fail','--location','--silent','--show-error','--retry','2',
        'https://go.microsoft.com/fwlink/?linkid=2124701','--output',$WebView2Installer)
}
$WebView2Installer = (Resolve-Path -LiteralPath $WebView2Installer).Path
$signature = Get-AuthenticodeSignature -LiteralPath $WebView2Installer
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)' -or
    (Get-Item -LiteralPath $WebView2Installer).Length -lt 50MB) { throw 'A valid Microsoft Evergreen x64 offline installer is required.' }

$msiByScope = @{}
$codeByScope = @{}
foreach ($scope in @('perUser','perMachine')) {
    $machine = $scope -eq 'perMachine'
    $base = if ($machine) { 'ProgramFiles64Folder' } else { 'LocalAppDataFolder' }
    $folder = if ($TestBuild) { 'FileMind Installer Test' } else { 'FileMind' }
    $registration = if ($TestBuild) { 'Software\FileMind\InstallerTest' } else { 'Software\FileMind\WindowsSetup' }
    $identity = if ($TestBuild) { 'FileMind.InstallerTest' } else { 'FileMind.WindowsSetup' }
    $privileges = if ($machine) { 'elevated' } else { 'limited' }
    $testFault = if ($TestBuild) { 'yes' } else { 'no' }
    $variant = if ($TestBuild) { 'test' } else { 'release' }
    $productCode = Get-ProductCode "$identity.$scope.Product.$version"
    $codeByScope[$scope] = $productCode
    $definitions = @(
        "-dScope=$scope", "-dBaseFolder=$base", "-dFolderName=$folder", "-dPrivileges=$privileges",
        "-dVersion=$version", "-dPayload=$payload", "-dIcon=$icon", "-dTestFault=$testFault",
        "-dDisplayName=$folder", "-dRegistrationKey=$registration",
        "-dProductCode=$productCode",
        "-dUpgradeCode=$(Get-ProductCode "$identity.$scope.Upgrade")"
    )
    foreach ($component in @('Main','Registration','Desktop','Start')) {
        $definitions += "-d${component}Component=$(Get-ProductCode "$identity.$scope.$component")"
    }
    $obj = Join-Path $WorkDirectory "FileMind-$scope-$variant.wixobj"
    $msi = Join-Path $WorkDirectory "FileMind-$scope-$variant.msi"
    Invoke-Checked (Join-Path $WixBin 'candle.exe') (@('-nologo','-arch','x64','-out',$obj) + $definitions +
        @( (Join-Path $installer 'engine/FileMind.wxs') ))
    Invoke-Checked (Join-Path $WixBin 'light.exe') @('-nologo','-sval','-spdb','-out',$msi,$obj)
    Sign-Binary $msi
    $msiByScope[$scope] = $msi
}

$payloadHash = Get-Hash $payload
$runtimeHash = Get-Hash $WebView2Installer
$userHash = Get-Hash $msiByScope.perUser
$machineHash = Get-Hash $msiByScope.perMachine
$payloadSize = (Get-Item -LiteralPath $payload).Length
$runtimeSize = (Get-Item -LiteralPath $WebView2Installer).Length
$stageSize = [Math]::Max((Get-Item -LiteralPath $msiByScope.perUser).Length,(Get-Item -LiteralPath $msiByScope.perMachine).Length)
$metadata = Join-Path $WorkDirectory 'BuildInfo.cs'
@"
using System.Reflection;
[assembly: AssemblyTitle("FileMind Installer")]
[assembly: AssemblyDescription("FileMind Windows Setup")]
[assembly: AssemblyProduct("FileMind")]
[assembly: AssemblyCompany("FileMind")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: AssemblyInformationalVersion("$version")]
namespace FileMindSetup {
  internal static class BuildInfo {
    public const string Version = "$version";
    public const string PayloadHash = "$payloadHash";
    public const long PayloadSize = ${payloadSize}L;
    public const string RuntimeHash = "$runtimeHash";
    public const long RuntimeSize = ${runtimeSize}L;
    public const long PackageSize = ${stageSize}L;
    public const string UserHash = "$userHash";
    public const string MachineHash = "$machineHash";
    public const string UserProduct = "$($codeByScope.perUser)";
    public const string MachineProduct = "$($codeByScope.perMachine)";
  }
}
"@ | Set-Content -LiteralPath $metadata -Encoding UTF8

$framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$compiler = & $vswhere -latest -products '*' -find 'MSBuild\Current\Bin\Roslyn\csc.exe' | Select-Object -First 1
if (!$compiler) { throw 'Install the Visual Studio 2022 Build Tools with MSBuild and the C# compiler.' }
$references = @('WindowsBase','PresentationFramework','PresentationCore') |
    ForEach-Object { "/reference:$(Join-Path $framework "WPF/$_.dll")" }
$filename = if ($TestBuild) { 'Setup-Test.exe' } else { 'Setup.exe' }
$setup = Join-Path $ArtifactDirectory $filename
$sources = @(Get-ChildItem -Path (Join-Path $installer 'src/*.cs') | ForEach-Object FullName)
$defines = if ($TestBuild) { @('/define:TEST_BUILD') } else { @() }
Invoke-Checked $compiler (@('/nologo','/target:winexe','/platform:x64','/optimize+',
    '/codepage:65001', "/reference:$framework/System.Xaml.dll", "/reference:$framework/System.Windows.Forms.dll", "/out:$setup",
    "/win32icon:$icon", "/win32manifest:$(Join-Path $installer 'src/setup.manifest')",
    "/resource:$png,Brand.png", "/resource:$($msiByScope.perUser),User.msi",
    "/resource:$($msiByScope.perMachine),Machine.msi", "/resource:$WebView2Installer,WebView2.exe") +
    $references + $defines + $sources + @($metadata))
Sign-Binary $setup
Assert-X64 $setup
$commit = if (Test-Path -LiteralPath (Join-Path $FileMindRoot '.git')) { git -C $FileMindRoot rev-parse HEAD } else { $null }
[ordered]@{
    product = 'FileMind'; version = $version; architecture = 'x64'; sourceCommit = $commit
    asset = $filename; sha256 = Get-Hash $setup; payloadSha256 = $payloadHash
    webView2Sha256 = $runtimeHash; webView2Version = (Get-Item -LiteralPath $WebView2Installer).VersionInfo.ProductVersion
    authenticode = [string](Get-AuthenticodeSignature -LiteralPath $setup).Status
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $ArtifactDirectory "$filename.json") -Encoding UTF8
Write-Output $setup
