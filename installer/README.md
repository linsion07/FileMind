# FileMind Windows 安装器

独立安装器工程。界面采用 WPF，文件部署由 Windows Installer 执行。目标系统为 Windows 10 22H2 和 Windows 11 x64，安装器使用系统随附的 .NET Framework 4.8 或更高版本。单个 `Setup.exe` 内含当前用户和所有用户两套 MSI，以及微软签名的 WebView2 Evergreen x64 离线包。

## 构建

将本目录放到 FileMind 工作树的 `installer/`。也可将独立工程和 FileMind 工作树放在不同位置，通过 `-FileMindRoot` 指定源码位置。安装器开发和打包不要求编辑 FileMind 的 React、TypeScript 或 Rust 源码。

构建机需要 Windows x64、Visual Studio 2022 Build Tools（MSBuild、C# 编译器、MSVC x64 与 Windows SDK）、Node/npm、Rust MSVC x64 工具链、PowerShell 7 和解压后的 WiX 3.14.1 二进制工具。安装目标电脑使用 Windows 自带的运行组件。WiX 只用于构建 MSI。

```powershell
./installer/scripts/Build.ps1 -FileMindRoot . -WixBin C:/tools/wix314 -WorkDirectory C:/build/filemind-setup -ArtifactDirectory ./installer/dist -BuildApp
```

已有正式模式 x64 构建时省略 `-BuildApp`。脚本读取 `src-tauri/target/x86_64-pc-windows-msvc/release/filemind.exe`，对照 Tauri 配置、npm 版本、PE 架构和文件版本。当前 FileMind 输出为单个 EXE。未来 Tauri 配置增加资源或 sidecar 时，脚本会要求先补齐相应的 MSI 组件。版本应使用稳定的 `X.Y.Z`，并符合 Windows Installer 的数值范围。

脚本默认从微软下载 WebView2 x64 离线包。重复构建可用 `-WebView2Installer <路径>` 提供缓存文件。构建时核验微软的 Authenticode 签名，部署前核验嵌入 MSI 和离线包的 SHA-256，完成后核对已部署的主程序。输出包括 `Setup.exe` 与记录源码提交、版本和哈希的 `Setup.exe.json`。

`.github/workflows/setup.yml` 可手动触发 Windows 打包并保存 Actions 产物（`installer/dist` 已被 `.gitignore` 忽略）。同一提交仍由既有 `ci.yml` 执行 TypeScript 构建与测试及 Rust 检查。

## 安装和卸载

- 当前用户安装默认位于 `%LOCALAPPDATA%\FileMind`，可选择本机 NTFS 固定磁盘上的独立空文件夹。
- 所有用户安装默认位于 `%ProgramFiles%\FileMind`，目标须在 Program Files 系列目录下。Windows 负责 UAC 授权。这个目录约束保护全局程序文件。
- 已登记的 MSI 安装沿用原范围和目录。较新版本执行事务升级，同版本可修复和调整快捷方式。较低版本会被拒绝。
- 检测到旧版 Tauri NSIS 登记时，使用 Windows「已安装的应用」运行旧版卸载器，保留数据，然后运行当前 Setup。该迁移涉及旧版卸载和新安装两个步骤。默认保留 FileMind 的 WebView2 配置、Windows 凭据和应用数据目录。
- Windows「已安装的应用」可卸载 MSI。保留的数据可在重新安装后继续使用。需要清理当前账户数据时，从 Setup 欢迎页进入「卸载 FileMind」，勾选并在独立确认框授权。先处理 FileMind 清理隔离区中的待恢复文件。全局安装的其他 Windows 账户数据由各账户管理。
- 取消会在 MSI 可以安全停止时触发回滚。WebView2 使用微软独立安装包，共享运行时可能在取消或 FileMind 回滚后依然可用。日志位于 `%LOCALAPPDATA%\FileMind Setup\Logs`。经校验的 MSI 保存在同级 `Packages`，供 Windows Installer 在修复或回滚重试时读取原始包。安装目录已被占用时，关闭 FileMind 后重试。

## GitHub Releases 签名接口

正式发布以代码签名证书运行 `Build.ps1 -SigningThumbprint <SHA1> -SignTool <signtool.exe>`。脚本分别签署两个 MSI 和外层 Setup。使用 `Release.ps1 -Setup <Setup.exe> -SigningThumbprint <SHA1>` 生成签名清单，将 EXE、`FileMind-win-x64.json` 和 `FileMind-win-x64.p7s` 上传到对应的稳定 `vX.Y.Z` Release。

更新端从受信任渠道获取签名证书 SHA-256 后，调用 `Release.ps1 -InstalledVersion <版本> -SignerSha256 <SHA256>` 检查 GitHub Releases。提供现有目录给 `-DownloadDirectory` 时，脚本下载签名清单指定的 EXE 并检查版本、尺寸、SHA-256、分离签名和 Authenticode 证书，随后返回通过验证的本地路径。交互升级由该 Setup 完成。私有仓库访问沿用调用者现有的 GitHub CLI 凭据。

## 工程入口

| 文件 | 职责 |
| --- | --- |
| `src/Wizard.cs`、`src/Appearance.cs` | 窗口、WPF 控件、主题、界面状态和动效 |
| `src/Installation.cs` | 安装预检、嵌入资源校验、WebView2 和执行协调 |
| `src/WindowsInstaller.cs` | Windows Installer 回调、原生任务进度、取消与结果 |
| `engine/FileMind.wxs` | MSI 安装、升级、卸载、应用注册与快捷方式 |
| `src/ProfilePurge.cs` | 当前账户的明确授权数据清理 |
| `scripts/Build.ps1`、`scripts/Release.ps1` | 打包和签名更新接口 |
| `scripts/Test-Lifecycle.ps1` | 使用两个真实 App 版本检查事务生命周期 |

生命周期脚本使用 `Build.ps1 -TestBuild` 生成的两个安装器。测试构建含故障注入入口，只供临时测试账户或干净的测试机器使用。常规输出命名为 `Setup.exe`。
