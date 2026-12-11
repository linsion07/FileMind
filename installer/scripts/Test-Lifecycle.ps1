[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PreviousSetup,
    [Parameter(Mandatory)][string]$CurrentSetup,
    [Parameter(Mandatory)][string]$LogDirectory
)
$ErrorActionPreference = 'Stop'
$PreviousSetup = (Resolve-Path -LiteralPath $PreviousSetup).Path
$CurrentSetup = (Resolve-Path -LiteralPath $CurrentSetup).Path
$LogDirectory = [IO.Path]::GetFullPath($LogDirectory)
$testName = 'FileMind Installer Test'
$reg = 'HKCU:\Software\FileMind\InstallerTest'
$appProfile = Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'app.filemind.desktop'
$id = [guid]::NewGuid().ToString('N').Substring(0, 10)
$target = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) "Temp\FileMind 安装测试 $id"
$userFile = Join-Path $target 'keep.txt'
$app = Join-Path $target 'filemind.exe'
$marker = Join-Path $appProfile "installer-test-$id.txt"
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) "$testName.lnk"
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) "$testName.lnk"
$hives = @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall')
$existing = Get-ItemProperty ($hives | ForEach-Object { "$_\*" }) -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -eq $testName }
if ($existing -or (Test-Path -LiteralPath $reg) -or (Test-Path -LiteralPath $desktop) -or (Test-Path -LiteralPath $menu)) {
    throw 'Run on a disposable profile or test VM with no existing FileMind installation or shortcut.'
}
New-Item -ItemType Directory -Force $LogDirectory | Out-Null
$transcript = Join-Path $LogDirectory 'results.txt'
$msi = New-Object -ComObject WindowsInstaller.Installer
if (-not ('FileMindInstallerTest.Native' -as [type])) {
    Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
namespace FileMindInstallerTest {
    public static class Native {
        [DllImport("msi.dll", CharSet = CharSet.Unicode)]
        public static extern int MsiQueryProductState(string productCode);
    }
}
'@
}
function Get-MsiName([string]$Code) {
    if ([FileMindInstallerTest.Native]::MsiQueryProductState($Code) -ne 5) { return $null }
    $msi.GetType().InvokeMember('ProductInfo', 'GetProperty', $null, $msi, @($Code,'InstalledProductName'))
}
function Assert([bool]$Pass, [string]$Description) {
    if (!$Pass) { throw $Description }
    "PASS $Description" | Tee-Object -FilePath $transcript -Append | Out-Host
}
function Test-Setup([string]$Setup, [string]$Name, [string]$Action, [uint32]$Expected, [string[]]$Flags = @()) {
    $log = Join-Path $LogDirectory "$Name.log"
    $arguments = @('--engine-test', $Action, "`"$target`"", "`"$log`"") + $Flags
    $process = Start-Process -FilePath $Setup -ArgumentList $arguments -PassThru -Wait -WindowStyle Hidden
    Assert ($process.ExitCode -eq $Expected) "$Name exit code $($process.ExitCode), expected $Expected."
}

$createdProfile = !(Test-Path -LiteralPath $appProfile)
$oldVersion = (Get-Item -LiteralPath $PreviousSetup).VersionInfo.ProductVersion
$newVersion = (Get-Item -LiteralPath $CurrentSetup).VersionInfo.ProductVersion
try {
    if ($createdProfile) { New-Item -ItemType Directory -Path $appProfile | Out-Null }
    if ((Get-Item -LiteralPath $appProfile).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing a profile stored on a reparse point.' }
    New-Item -ItemType File -Path $marker -Value $id | Out-Null
    Test-Setup $PreviousSetup '01-first-install' 'install' 0 @('desktop')
    $oldHash = (Get-FileHash -LiteralPath $app).Hash
    $oldCode = Get-ItemPropertyValue -LiteralPath $reg -Name ProductCode
    Assert ((Get-Item -LiteralPath $app).VersionInfo.ProductVersion -eq $oldVersion) "First install uses official $oldVersion app payload at the custom Unicode path."
    Assert ((Test-Path -LiteralPath $desktop) -and (Test-Path -LiteralPath $menu)) 'Both requested Windows shortcuts exist.'
    Assert ((Get-MsiName $oldCode) -eq $testName) 'Windows Installer uninstall registration exists.'
    Set-Content -LiteralPath $userFile -Value $id

    $handle = [IO.File]::Open($app, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    try { Test-Setup $CurrentSetup '02-file-in-use' 'install' 1 }
    finally { $handle.Dispose() }
    Assert ((Get-Content -LiteralPath (Join-Path $LogDirectory '02-file-in-use.log') -Raw).Contains('正在使用')) 'File lock is detected and reported.'

    Test-Setup $CurrentSetup '03-cancel-upgrade' 'install' 1602 @('cancel')
    Assert ((Get-FileHash -LiteralPath $app).Hash -eq $oldHash) 'Cancellation retains the previously installed EXE.'
    Assert ((Get-ItemPropertyValue -LiteralPath $reg -Name ProductCode) -eq $oldCode) 'Cancellation retains old registration.'

    Test-Setup $CurrentSetup '04-fault-rollback' 'install' 1603 @('fail')
    Assert ((Get-FileHash -LiteralPath $app).Hash -eq $oldHash) 'Failed transaction restores old program bytes.'
    Assert ((Get-ItemPropertyValue -LiteralPath $reg -Name ProductCode) -eq $oldCode) 'Failed transaction restores old registration.'
    Assert ((Test-Path -LiteralPath $desktop) -and (Test-Path -LiteralPath $menu)) 'Rollback restores both previous shortcuts.'

    Test-Setup $CurrentSetup '05-upgrade' 'install' 0
    Assert ((Get-Item -LiteralPath $app).VersionInfo.ProductVersion -eq $newVersion) "Cover upgrade deploys the real $newVersion program."
    Assert (!(Get-MsiName $oldCode)) 'Upgrade retires the old Windows Installer registration.'
    Assert (!(Test-Path -LiteralPath $desktop) -and (Test-Path -LiteralPath $menu)) 'New shortcut selections are applied.'
    Test-Setup $CurrentSetup '06-repair' 'install' 0 @('desktop')
    Assert (Test-Path -LiteralPath $desktop) 'Same-version repair can add a shortcut.'
    Test-Setup $CurrentSetup '07-uninstall' 'remove' 0
    Assert (!(Test-Path -LiteralPath $app) -and !(Test-Path -LiteralPath $reg)) 'Uninstall removes executable and registration.'
    Assert (!(Test-Path -LiteralPath $desktop) -and !(Test-Path -LiteralPath $menu)) 'Uninstall removes both MSI-owned shortcuts.'
    Assert ((Get-Content -LiteralPath $marker -Raw) -eq $id) 'Default uninstall preserves FileMind account data.'
    Assert ((Get-Content -LiteralPath $userFile -Raw).Trim() -eq $id) 'Uninstall preserves unrelated files in the installation directory.'
}
finally {
    $remaining = Get-ItemProperty -LiteralPath $reg -ErrorAction SilentlyContinue
    if ($remaining -and $remaining.Path.TrimEnd('\') -eq $target.TrimEnd('\')) {
        Start-Process -FilePath "$env:WINDIR\System32\msiexec.exe" -ArgumentList '/x',$remaining.ProductCode,'/qn','/norestart' -Wait -WindowStyle Hidden
    }
    foreach ($file in @($marker,$userFile)) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { [IO.File]::Delete($file) }
    }
    foreach ($folder in @($target) + $(if ($createdProfile) { @($appProfile) } else { @() })) {
        if ((Test-Path -LiteralPath $folder -PathType Container) -and !(Get-ChildItem -LiteralPath $folder -Force | Select-Object -First 1)) {
            [IO.Directory]::Delete($folder, $false)
        }
    }
}
