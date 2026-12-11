using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace FileMindSetup
{
    internal sealed class Choices
    {
        public bool Machine, Desktop, Start, Remove, Purge;
        public string Path;
#if TEST_BUILD
        public bool InjectFailure, InjectCancel;
#endif
    }

    internal sealed class Installed
    {
        public string Path, Code, Version;
        public bool Machine, Desktop, Start, Legacy;
    }

    internal sealed class Plan
    {
        public Choices Choices;
        public string Path;
        public Installed Existing;
        public bool RuntimeNeeded;
        public long Free, Required;
    }

    internal enum Step { Package, Runtime, WindowsInstaller, Verify }

    internal sealed class Update
    {
        public Step Step;
        public string Task;
        public double? Fraction;
        public bool Done, Rollback;
    }

    internal sealed class InstallResult
    {
        public string Executable, Log, PurgeError;
        public bool Restart;
    }

    internal sealed class InstallError : Exception
    {
        public uint Code;
        public InstallError(uint code, string message) : base(message) { Code = code; }
    }

    internal static class Installation
    {
#if TEST_BUILD
        const string Registration = @"Software\FileMind\InstallerTest";
        const string SourceRoot = "FileMind Installer Test";
#else
        const string Registration = @"Software\FileMind\WindowsSetup";
        const string SourceRoot = "FileMind Setup";
#endif
        const string Arp = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
        const string AppId = "app.filemind.desktop";
        const string Runtime = @"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        const long MiB = 1024L * 1024;

        public static string DefaultPath(bool machine)
        {
            return System.IO.Path.Combine(Environment.GetFolderPath(machine
                ? Environment.SpecialFolder.ProgramFiles : Environment.SpecialFolder.LocalApplicationData),
#if TEST_BUILD
                "FileMind Installer Test");
#else
                "FileMind");
#endif
        }

        public static Installed Find(bool machine)
        {
            RegistryHive hive = machine ? RegistryHive.LocalMachine : RegistryHive.CurrentUser;
            using (var root = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
            using (var key = root.OpenSubKey(Registration))
            {
                var code = key == null ? null : key.GetValue("ProductCode") as string;
                Guid id;
                if (Guid.TryParseExact(code, "B", out id))
                {
                    var where = key.GetValue("Path") as string;
                    if (!String.IsNullOrWhiteSpace(where))
                        return new Installed { Machine = machine, Code = code, Path = where,
                            Version = key.GetValue("Version") as string,
                            Desktop = (int?)key.GetValue("DesktopShortcut") == 1,
                            Start = (int?)key.GetValue("StartShortcut") == 1 };
                }
            }
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            using (var root = RegistryKey.OpenBaseKey(hive, view))
            using (var uninstall = root.OpenSubKey(Arp))
            {
                if (uninstall == null) continue;
                foreach (var name in uninstall.GetSubKeyNames())
                using (var key = uninstall.OpenSubKey(name))
                {
                    if (key == null || !String.Equals(name, "FileMind", StringComparison.OrdinalIgnoreCase) ||
                        !String.Equals(key.GetValue("DisplayName") as string, "FileMind", StringComparison.Ordinal)) continue;
                    string where = (key.GetValue("InstallLocation") as string ?? "").Trim('"', ' ');
                    if (where.Length == 0)
                    {
                        var command = (key.GetValue("UninstallString") as string ?? "").Trim();
                        int end = command.IndexOf("uninstall.exe", StringComparison.OrdinalIgnoreCase);
                        if (end > 0 && command.IndexOf("msiexec", StringComparison.OrdinalIgnoreCase) < 0)
                            where = System.IO.Path.GetDirectoryName(command.Substring(0, end + "uninstall.exe".Length).Trim('"'));
                    }
                    return new Installed { Machine = machine, Path = where, Legacy = true,
                        Version = key.GetValue("DisplayVersion") as string };
                }
            }
            return null;
        }

        static bool HasRuntime(bool machine)
        {
            var hives = machine ? new[] { RegistryHive.LocalMachine }
                : new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser };
            foreach (var hive in hives)
            foreach (var view in new[] { RegistryView.Registry32, RegistryView.Registry64 })
            using (var root = RegistryKey.OpenBaseKey(hive, view))
            using (var key = root.OpenSubKey(Runtime))
            {
                Version version;
                if (key != null && Version.TryParse(key.GetValue("pv") as string, out version) && version.Major > 0)
                    return true;
            }
            return false;
        }

        static void RequireRollback()
        {
            foreach (var hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
            using (var root = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
            using (var key = root.OpenSubKey(@"Software\Policies\Microsoft\Windows\Installer"))
                if (key != null && (int?)key.GetValue("DisableRollback") == 1)
                    throw new IOException("Windows Installer 策略禁止回滚，无法安全执行操作。请联系系统管理员。");
        }

        static bool Same(string a, string b)
        {
            return String.Equals(a.TrimEnd('\\'), b.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }

        static bool Under(string path, string root)
        {
            return !String.IsNullOrWhiteSpace(root) &&
                path.StartsWith(root.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
        }

        static string NormalPath(string value)
        {
            if (String.IsNullOrWhiteSpace(value) || value.Length < 4 || value[1] != ':' ||
                !Char.IsLetter(value[0]) || value[2] != '\\' || value.IndexOfAny(new[] { '"', ';', '[', ']', '%' }) >= 0 ||
                value.Substring(2).Contains(":"))
                throw new IOException("请选择本机磁盘上的绝对路径。");
            var full = System.IO.Path.GetFullPath(value.Trim()).TrimEnd('\\');
            if (full.Length > 200 || full.Length < 4 || !Same(full, value.Trim()) ||
                full.Split('\\').Skip(1).Any(part => part.EndsWith(".") || part.EndsWith(" ")))
                throw new IOException("请选择有效的独立文件夹，路径长度最多为 200 个字符。");
            return full;
        }

        static void RejectReparseAncestors(string full)
        {
            for (var current = new DirectoryInfo(full); current != null; current = current.Parent)
            {
                try
                {
                    var flags = File.GetAttributes(current.FullName);
                    if ((flags & FileAttributes.Directory) == 0 || (flags & FileAttributes.ReparsePoint) != 0)
                        throw new IOException("路径包含目录联接、符号链接或文件：" + current.FullName);
                }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
            }
        }

        static readonly string[] Profiles = {
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData)
        };

        public static Plan Check(Choices choices, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            if (!Environment.Is64BitOperatingSystem || Environment.OSVersion.Version.Major < 10 ||
                Environment.OSVersion.Version.Build < 19045)
                throw new PlatformNotSupportedException("请使用 Windows 10 22H2 或 Windows 11 的 x64 版本。");
            RequireRollback();
            var existing = Find(choices.Machine);
            var other = Find(!choices.Machine);
            if (existing != null && existing.Legacy)
                throw new IOException("检测到早期 FileMind " + (existing.Version ?? "") +
                    "。请在 Windows「已安装的应用」卸载旧版，保留应用数据，然后重新运行此安装器。");
            if (other != null && !choices.Remove)
                throw new IOException("另一安装范围已有 FileMind。请沿用原安装范围，或先卸载原版本再切换。");
            if (choices.Remove && existing == null) throw new IOException("找不到可卸载的 FileMind。");
            var full = NormalPath(choices.Remove || existing != null ? existing.Path : choices.Path);
            if (!choices.Remove && existing != null && !Same(full, choices.Path))
                throw new IOException("覆盖升级需要沿用已登记的安装目录。");
            if (!choices.Remove && existing != null && new Version(existing.Version) > new Version(BuildInfo.Version))
                throw new IOException("已安装较新的 FileMind " + existing.Version + "。");
            var drive = new DriveInfo(System.IO.Path.GetPathRoot(full));
            if (drive.DriveType != DriveType.Fixed || !drive.IsReady ||
                !String.Equals(drive.DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase))
                throw new IOException("请选择本机 NTFS 固定磁盘。");
            RejectReparseAncestors(full);
            if (!choices.Remove)
            {
                var programs = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                var programsX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                bool programChild = Under(full, programs) || Under(full, programsX86);
                if (choices.Machine && !programChild)
                    throw new IOException("全局安装目录需位于 Program Files 或 Program Files (x86) 下。");
                if (!choices.Machine && (programChild || Same(full, programs) || Same(full, programsX86)))
                    throw new IOException("当前用户安装请选择 Program Files 之外的路径。");
                var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
                if (Same(full, windows) || Under(full, windows) ||
                    Profiles.Any(profile => Same(full, System.IO.Path.Combine(profile, AppId)) ||
                        Under(full, System.IO.Path.Combine(profile, AppId))))
                    throw new IOException("请选择独立的安装目录。");
                if (existing == null && Directory.Exists(full) && Directory.EnumerateFileSystemEntries(full).Any())
                    throw new IOException("请选择空文件夹，或提供一个尚未创建的文件夹。");
                if (!choices.Machine) ProbeWritable(full);
            }
            CheckFile(full);
            bool needsRuntime = !choices.Remove && !HasRuntime(choices.Machine);
            long needed = choices.Remove ? 0 : BuildInfo.PayloadSize * 2 + 32 * MiB;
            var system = new DriveInfo(System.IO.Path.GetPathRoot(Environment.SystemDirectory));
            var cache = new DriveInfo(System.IO.Path.GetPathRoot(WorkRoot));
            long systemReserve = choices.Remove ? 32 * MiB : BuildInfo.PackageSize + 32 * MiB + (needsRuntime ? 768 * MiB : 0);
            long tempReserve = choices.Remove ? 0 : BuildInfo.PackageSize + (needsRuntime ? BuildInfo.RuntimeSize : 0);
            if (Same(cache.Name, system.Name))
            {
                systemReserve += tempReserve;
                tempReserve = 0;
            }
            if (Same(drive.Name, cache.Name)) needed += tempReserve;
            else if (cache.AvailableFreeSpace < tempReserve) throw new IOException("临时文件所在磁盘空间不足。");
            if (Same(drive.Name, system.Name)) needed += systemReserve;
            else if (system.AvailableFreeSpace < systemReserve) throw new IOException("Windows 系统盘空间不足。");
            if (drive.AvailableFreeSpace < needed) throw new IOException("安装目标磁盘剩余空间不足。");
            token.ThrowIfCancellationRequested();
            return new Plan { Choices = choices, Path = full, Existing = existing, RuntimeNeeded = needsRuntime,
                Free = drive.AvailableFreeSpace, Required = needed };
        }

        static void ProbeWritable(string path)
        {
            while (!Directory.Exists(path)) path = System.IO.Path.GetDirectoryName(path);
            var probe = System.IO.Path.Combine(path, ".filemind-write-" + Guid.NewGuid().ToString("N"));
            using (new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
        }

        static void CheckFile(string folder)
        {
            string executable = System.IO.Path.Combine(folder, "filemind.exe");
            if (!File.Exists(executable)) return;
            if ((File.GetAttributes(executable) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("现有 FileMind 程序是重解析点，请检查安装目录。");
            try { using (File.Open(executable, FileMode.Open, FileAccess.Read, FileShare.None)) { } }
            catch (IOException) { throw new IOException("FileMind 程序文件正在使用。请退出 FileMind 后重试。"); }
        }

        static string WorkRoot
        {
            get { return System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), SourceRoot); }
        }

        public static string NewLog()
        {
            var directory = System.IO.Path.Combine(WorkRoot, "Logs");
            RejectReparseAncestors(directory);
            Directory.CreateDirectory(directory);
            return System.IO.Path.Combine(directory, DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".log");
        }

        public static void WriteLog(string path, string message)
        {
            File.AppendAllText(path, DateTimeOffset.Now.ToString("O") + " " + message + Environment.NewLine);
        }

        static FileStream Extract(string resource, string path, string expected, CancellationToken token, Action<double> progress)
        {
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
            using (var target = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                if (source == null) throw new IOException("安装包缺少 " + resource);
                var buffer = new byte[1024 * 1024];
                int count;
                double last = -1;
                while ((count = source.Read(buffer, 0, buffer.Length)) > 0)
                {
                    token.ThrowIfCancellationRequested();
                    target.Write(buffer, 0, count);
                    double fraction = (double)source.Position / source.Length;
                    if (fraction - last >= .025 || fraction == 1)
                    {
                        progress(fraction);
                        last = fraction;
                    }
                }
            }
            return OpenVerified(path, expected, token);
        }

        static FileStream OpenVerified(string path, string expected, CancellationToken token)
        {
            // Keep the source read-locked against writes and replacement while MSI or WebView2 opens it.
            var verified = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            try
            {
                token.ThrowIfCancellationRequested();
                using (var sha = SHA256.Create())
                    if (!String.Equals(Hex(sha.ComputeHash(verified)), expected, StringComparison.Ordinal))
                        throw new IOException("安装包 SHA-256 校验失败，请重新获取 Setup.exe。");
                verified.Position = 0;
                token.ThrowIfCancellationRequested();
                return verified;
            }
            catch { verified.Dispose(); throw; }
        }

        static string CachePackage(Choices choices, string staging, CancellationToken token, Action<Update> report)
        {
            string expected = choices.Machine ? BuildInfo.MachineHash : BuildInfo.UserHash;
            string sourceDirectory = System.IO.Path.Combine(WorkRoot, "Packages", BuildInfo.Version + "-" + expected);
            RejectReparseAncestors(sourceDirectory);
            Directory.CreateDirectory(sourceDirectory);
            string destination = System.IO.Path.Combine(sourceDirectory, "FileMind.msi");
            if (File.Exists(destination))
            {
                if ((File.GetAttributes(destination) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("已缓存的安装包是重解析点，请检查安装缓存。");
                return destination;
            }
            using (Extract(choices.Machine ? "Machine.msi" : "User.msi", staging, expected, token,
                value => Report(report, Step.Package, "正在解包并校验安装文件", value))) { }
            File.Move(staging, destination);
            // Windows Installer may need the original MSI again after repair or an upgrade rollback.
            return destination;
        }

        static string Hex(byte[] bytes) { return BitConverter.ToString(bytes).Replace("-", ""); }

        static void VerifyApplication(string path)
        {
            using (var file = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var sha = SHA256.Create())
                if (!String.Equals(Hex(sha.ComputeHash(file)), BuildInfo.PayloadHash, StringComparison.Ordinal))
                    throw new IOException("已部署程序的 SHA-256 校验失败。请修复安装并查看日志。");
        }

        static void Report(Action<Update> report, Step step, string task, double? value = null, bool done = false)
        {
            report(new Update { Step = step, Task = task, Fraction = value, Done = done });
        }

        public static InstallResult Run(Choices choices, string log, IntPtr owner, CancellationToken token, Action<Update> report)
        {
            var result = new InstallResult { Log = log };
            var workspace = System.IO.Path.Combine(WorkRoot, "session-" + Guid.NewGuid().ToString("N"));
            try
            {
                WriteLog(log, (choices.Remove ? "Uninstall " : "Install ") + BuildInfo.Version + (choices.Machine ? " machine" : " current-user"));
                var plan = Check(choices, token);
                Directory.CreateDirectory(workspace);
                if (choices.Remove)
                {
                    Report(report, Step.WindowsInstaller, "Windows Installer 正在卸载");
                    result.Restart = WindowsInstaller.Run(plan, null, owner, log, token, report);
                    if (choices.Purge)
                    {
                        if (result.Restart) result.PurgeError = "请先重启 Windows，再单独清除当前账户的 FileMind 数据。";
                        else
                        {
                            try { ProfilePurge.Delete(Profiles.Select(p => System.IO.Path.Combine(p, AppId))); }
                            catch (Exception error) { result.PurgeError = error.Message; }
                        }
                    }
                    Report(report, Step.Verify, "已完成卸载", 1, true);
                    return result;
                }
                string stagedMsi = System.IO.Path.Combine(workspace, "FileMind.msi");
                string msi = CachePackage(choices, stagedMsi, token, report);
                string runtime = System.IO.Path.Combine(workspace, "WebView2.exe");
                Report(report, Step.Package, "正在核验 Windows Installer 安装包");
                using (OpenVerified(msi, choices.Machine ? BuildInfo.MachineHash : BuildInfo.UserHash, token))
                {
                    Report(report, Step.Package, "安装包校验通过", 1, true);
                    if (plan.RuntimeNeeded)
                    {
                        using (Extract("WebView2.exe", runtime, BuildInfo.RuntimeHash, token,
                            value => Report(report, Step.Runtime, "正在校验 WebView2 离线包", value)))
                        {
                            token.ThrowIfCancellationRequested();
                            Report(report, Step.Runtime, "正在安装 WebView2，结束后可安全停止");
                            var start = new ProcessStartInfo(runtime, "/silent /install") { UseShellExecute = true, WorkingDirectory = workspace };
                            if (choices.Machine) start.Verb = "runas";
                            using (var process = Process.Start(start))
                            {
                                process.WaitForExit();
                                WriteLog(log, "WebView2 exit code " + process.ExitCode);
                                token.ThrowIfCancellationRequested();
                                if ((process.ExitCode != 0 && process.ExitCode != 3010) || !HasRuntime(choices.Machine))
                                    throw new IOException("WebView2 安装未完成，退出代码 " + process.ExitCode + "。");
                                result.Restart = process.ExitCode == 3010;
                            }
                        }
                    }
                    Report(report, Step.Runtime, "WebView2 已就绪", 1, true);
                    token.ThrowIfCancellationRequested();
                    CheckFile(plan.Path);
                    Report(report, Step.WindowsInstaller, "正在交给 Windows Installer");
                    result.Restart |= WindowsInstaller.Run(plan, msi, owner, log, token, report);
                }
                Report(report, Step.WindowsInstaller, "Windows Installer 已提交事务", 1, true);
                result.Executable = System.IO.Path.Combine(plan.Path, "filemind.exe");
                Report(report, Step.Verify, "正在核对已部署的 FileMind");
                if (!result.Restart) VerifyApplication(result.Executable);
                Report(report, Step.Verify, result.Restart ? "Windows 需要重启以完成部署" : "已验证程序文件", 1, true);
                WriteLog(log, "Install completed. Restart=" + result.Restart);
                return result;
            }
            catch (Exception error)
            {
                WriteLog(log, error.GetType().Name + " " + error.Message);
                throw;
            }
            finally
            {
                foreach (string name in new[] { "FileMind.msi", "WebView2.exe" })
                {
                    try { File.Delete(System.IO.Path.Combine(workspace, name)); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
                try { if (Directory.Exists(workspace)) Directory.Delete(workspace, false); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }
}
