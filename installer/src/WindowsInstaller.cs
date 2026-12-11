using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace FileMindSetup
{
    internal sealed class WindowsInstaller
    {
        const uint ProgressMessage = 0x0A, ActionStart = 0x08, ActionData = 0x09;
        const uint ErrorMessage = 0x01, FatalExit = 0x00, FilesInUse = 0x05, RmFilesInUse = 0x19;
        const uint UiNone = 2, UiUacOnly = 0x200;
        const uint Filter = (1u << 10) | (1u << 8) | (1u << 9) | (1u << 1) | 1u | (1u << 5) | (1u << 25);
        readonly Plan plan;
        readonly CancellationToken cancellation;
        readonly Action<Update> report;
        int total, position, stepSize;
        bool active, forward, actionData, rollingBack, sentCancel, locked;
        string task = "Windows Installer 正在准备事务";
        string error;
        double last = -1;

        WindowsInstaller(Plan plan, CancellationToken cancellation, Action<Update> report)
        {
            this.plan = plan;
            this.cancellation = cancellation;
            this.report = report;
        }

        public static bool Run(Plan plan, string package, IntPtr owner, string log, CancellationToken cancellation, Action<Update> report)
        {
            cancellation.ThrowIfCancellationRequested();
            var session = new WindowsInstaller(plan, cancellation, report);
            return session.Execute(package, owner, log);
        }

        bool Execute(string package, IntPtr owner, string log)
        {
            Handler handler = Receive;
            IntPtr oldOwner = owner;
            uint oldLevel = MsiSetInternalUI(UiNone | UiUacOnly, ref oldOwner);
            const uint verboseLog = 0x1FFF;
            uint status;
            try
            {
                var logging = MsiEnableLog(verboseLog, log + ".msi.log", 0);
                if (logging != 0) throw new InstallError(logging, "无法创建 Windows Installer 日志。");
                IntPtr previous;
                var external = MsiSetExternalUIRecord(handler, Filter, IntPtr.Zero, out previous);
                if (external != 0) throw new InstallError(external, "无法连接 Windows Installer 进度回调。");
                try
                {
                    if (plan.Choices.Remove)
                        status = MsiConfigureProductEx(plan.Existing.Code, 0, 2, "REBOOT=ReallySuppress MSIRESTARTMANAGERCONTROL=DisableShutdown");
                    else
                    {
                        string expected = plan.Choices.Machine ? BuildInfo.MachineProduct : BuildInfo.UserProduct;
                        bool leftover = (plan.Existing == null || !String.Equals(plan.Existing.Code, expected, StringComparison.OrdinalIgnoreCase))
                            && MsiQueryProductState(expected) == 5;
                        status = 0;
                        if (leftover)
                        {
                            report(new Update { Step = Step.WindowsInstaller, Task = "正在清理上次中断的 Windows Installer 注册" });
                            status = MsiConfigureProductEx(expected, 0, 2, "REBOOT=ReallySuppress MSIRESTARTMANAGERCONTROL=DisableShutdown");
                        }
                        if (status == 0 || status == 1605) status = MsiInstallProduct(package, Command());
                    }
                }
                finally { MsiSetExternalUIRecord(null, 0, IntPtr.Zero, out previous); }
            }
            finally
            {
                MsiEnableLog(0, null, 0);
                MsiSetInternalUI(oldLevel, ref oldOwner);
                GC.KeepAlive(handler);
            }
            Installation.WriteLog(log, "Windows Installer exit code " + status + (error == null ? "" : ": " + error));
            if (status == 0 || status == 3010 || status == 1641) return status != 0;
            if (locked) throw new InstallError(status, "FileMind 程序文件正在使用。请关闭 FileMind 后重试。");
            if ((status == 1602 || status == 1603) && sentCancel) throw new OperationCanceledException("已停止 Windows Installer 事务。");
            throw new InstallError(status, ErrorText(status) + (String.IsNullOrWhiteSpace(error) ? "" : "\n" + error));
        }

        string Command()
        {
            var add = new List<string> { "Core" };
            var remove = new List<string>();
            var reinstall = new List<string> { "Core" };
            if (plan.Choices.Desktop) add.Add("Desktop"); else remove.Add("Desktop");
            if (plan.Choices.Start) add.Add("StartMenu"); else remove.Add("StartMenu");
            var command = new StringBuilder("REBOOT=ReallySuppress INSTALLFOLDER=\"")
                .Append(plan.Path).Append("\" ADDLOCAL=").Append(String.Join(",", add));
            if (plan.Existing != null && plan.Existing.Version == BuildInfo.Version)
            {
                if (plan.Existing.Desktop && plan.Choices.Desktop) reinstall.Add("Desktop");
                if (plan.Existing.Start && plan.Choices.Start) reinstall.Add("StartMenu");
                command.Append(" REINSTALLMODE=vamus REINSTALL=").Append(String.Join(",", reinstall));
                if (remove.Count != 0) command.Append(" REMOVE=").Append(String.Join(",", remove));
            }
#if TEST_BUILD
            if (plan.Choices.InjectFailure) command.Append(" FMTESTFAIL=1");
#endif
            return command.ToString();
        }

        static string ErrorText(uint code)
        {
            switch (code)
            {
                case 1602: case 1223: return "安装操作或 UAC 授权已取消。";
                case 1603: return "Windows Installer 遇到错误，已结束事务（1603）。";
                case 1612: return "Windows Installer 找不到原始安装包（1612）。请使用此前安装该版本的 Setup 重试修复。";
                case 1618: return "Windows 正在执行另一个安装。请等待结束后重试。";
                case 1625: return "Windows 安装策略阻止了操作（1625）。";
                case 1303: case 1925: case 5: return "权限不足。请检查目录权限或批准 UAC 提示。";
                case 1638: return "已存在冲突的 FileMind 安装版本（1638）。";
                default: return "Windows Installer 错误 " + code + "。";
            }
        }

        int Receive(IntPtr context, uint kind, uint record)
        {
            try
            {
                uint message = (kind >> 24) & 0xff;
                if (message == FilesInUse || message == RmFilesInUse)
                {
                    locked = true;
                    return 2;
                }
                if (message == ErrorMessage || message == FatalExit)
                {
                    var details = Format(record, 0, true);
                    if (!String.IsNullOrWhiteSpace(details)) error = details;
                    return 1;
                }
                bool changed = false;
                if (message == ActionStart)
                {
                    var action = Format(record, 1, false);
                    if (action == "Rollback") rollingBack = true;
                    var title = ActionName(action);
                    changed = title != null && title != task;
                    if (changed) task = title;
                }
                else if (message == ProgressMessage)
                {
                    switch (MsiRecordGetInteger(record, 1))
                    {
                        case 0:
                            total = MsiRecordGetInteger(record, 2);
                            forward = MsiRecordGetInteger(record, 3) == 0;
                            active = MsiRecordGetInteger(record, 4) == 0;
                            position = forward ? 0 : total;
                            if (!forward && sentCancel) rollingBack = true;
                            actionData = false;
                            last = -1;
                            changed = true;
                            break;
                        case 1:
                            stepSize = MsiRecordGetInteger(record, 2);
                            actionData = MsiRecordGetInteger(record, 3) == 1;
                            break;
                        case 2:
                            if (active) position += (forward ? 1 : -1) * MsiRecordGetInteger(record, 2);
                            break;
                        case 3:
                            if (active) total += MsiRecordGetInteger(record, 2);
                            break;
                    }
                }
                else if (message == ActionData && active && actionData)
                    position += (forward ? 1 : -1) * stepSize;

                bool cancel = cancellation.IsCancellationRequested;
#if TEST_BUILD
                cancel |= plan.Choices.InjectCancel && active && position > 0 && task == "正在部署程序文件";
#endif
                if (!sentCancel && !rollingBack && cancel)
                {
                    sentCancel = true;
                    report(new Update { Step = Step.WindowsInstaller, Task = "已请求取消，等待 Windows Installer 回滚", Rollback = true });
                    return 2;
                }
                if (sentCancel) return 0;
                double fraction = total > 0 ? Math.Max(0, Math.Min(1, (double)position / total)) : 0;
                if (changed || (active && Math.Abs(last - fraction) >= .01))
                {
                    last = fraction;
                    report(new Update { Step = Step.WindowsInstaller, Task = rollingBack ? "Windows Installer 正在回滚" : task,
                        Fraction = active && total > 0 ? (double?)fraction : null, Rollback = rollingBack });
                }
                return 0;
            }
            catch { return 0; } // Never unwind a managed exception into msi.dll.
        }

        static string ActionName(string action)
        {
            switch (action)
            {
                case "CostFinalize": return "正在核对磁盘空间与安装目标";
                case "RemoveExistingProducts": return "正在替换已安装版本";
                case "InstallFiles": return "正在部署程序文件";
                case "CreateShortcuts": return "正在创建所选快捷方式";
                case "WriteRegistryValues": return "正在写入 Windows 安装信息";
                case "RemoveFiles": return "正在移除旧程序文件";
                case "RemoveShortcuts": return "正在移除快捷方式";
                case "PublishProduct": return "正在注册 FileMind";
                case "InstallFinalize": return "Windows Installer 正在完成事务";
                default: return null;
            }
        }

        static string Format(uint record, uint field, bool formatted)
        {
            if (record == 0) return "";
            uint size = 4096;
            var value = new StringBuilder((int)size);
            if (formatted) MsiFormatRecord(IntPtr.Zero, record, value, ref size);
            else MsiRecordGetString(record, field, value, ref size);
            return value.ToString();
        }

        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        delegate int Handler(IntPtr context, uint message, uint record);
        [DllImport("msi.dll")] static extern uint MsiSetInternalUI(uint level, ref IntPtr owner);
        [DllImport("msi.dll")] static extern uint MsiSetExternalUIRecord(Handler handler, uint filter, IntPtr context, out IntPtr previous);
        [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiEnableLog(uint mode, string path, uint attributes);
        [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiInstallProduct(string package, string command);
        [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiConfigureProductEx(string product, int level, int state, string command);
        [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern int MsiQueryProductState(string product);
        [DllImport("msi.dll")] static extern int MsiRecordGetInteger(uint record, uint field);
        [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiRecordGetString(uint record, uint field, StringBuilder value, ref uint size);
        [DllImport("msi.dll", CharSet = CharSet.Unicode)] static extern uint MsiFormatRecord(IntPtr install, uint record, StringBuilder value, ref uint size);
    }
}
