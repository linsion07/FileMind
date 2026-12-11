using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shell;
using System.Windows.Threading;
using static FileMindSetup.Appearance;

namespace FileMindSetup
{
    internal enum Screen { Welcome, Configure, Check, Install, Complete, Error, Cancelled }

    internal sealed class Wizard : Window
    {
        readonly Grid shell = new Grid();
        readonly ContentControl page = new ContentControl();
        readonly StackPanel navigation = new StackPanel();
        readonly StackPanel secondary = new StackPanel { Orientation = Orientation.Horizontal };
        readonly StackPanel primary = new StackPanel { Orientation = Orientation.Horizontal };
        readonly TextBlock versionLabel = Text("WINDOWS  /  x64", 10, Muted, true);
        readonly Choices choices = new Choices { Desktop = false, Start = true };
        readonly Dictionary<Step, TextBlock> progressRows = new Dictionary<Step, TextBlock>();
        static readonly string[] labels = { "欢迎", "安装选项", "环境检查", "安装进度", "完成" };
        static readonly string[] steps = { "解包与完整性校验", "WebView2 运行环境", "Windows 安装事务", "核对安装结果" };
        Screen current;
        Installed user, machine;
        CancellationTokenSource work;
        TextBlock currentTask, progressValue;
        ProgressTrack progress;
        TextBox location;
        FrameworkElement overlay;
        IInputElement restoreFocus;
        bool allowClose, busy;
        string log;
        int theme;
        Button themeButton;
        IntPtr window;
        ScrollViewer scroll;

        public Wizard()
        {
            Title = "FileMind 安装器";
            Width = 760; Height = 480;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ResizeMode = ResizeMode.CanMinimize;
            WindowStyle = WindowStyle.None;
            FontFamily = new FontFamily("Segoe UI, Microsoft YaHei UI");
            UseLayoutRounding = true;
            SnapsToDevicePixels = true;
            SetTheme(Resources, theme);
            Paint(this, BackgroundProperty, Surface);
            WindowChrome.SetWindowChrome(this, new WindowChrome { CaptionHeight = 0,
                ResizeBorderThickness = new Thickness(0), GlassFrameThickness = new Thickness(0),
                CornerRadius = new CornerRadius(12), UseAeroCaptionButtons = false });
            GetVersions();
            var installed = user ?? machine;
            ConfigureScope(installed != null && installed.Machine, false);
            BuildShell();
            ShowWelcome();
            SourceInitialized += (s, e) =>
            {
                window = new WindowInteropHelper(this).Handle;
                int rounding = 2;
                DwmSetWindowAttribute(window, 33, ref rounding, 4);
            };
            Loaded += (s, e) =>
            {
                var area = SystemParameters.WorkArea;
                if (Height > area.Height - 20) Height = Math.Max(335, area.Height - 20);
                if (Width > area.Width - 20) Width = Math.Max(630, area.Width - 20);
                Enter(shell, 250, 5);
            };
            Closing += HandleClose;
            KeyDown += (s, e) =>
            {
                if (e.Key != Key.Escape) return;
                if (overlay != null) CloseOverlay(); else Close();
                e.Handled = true;
            };
            SystemEvents.UserPreferenceChanged += OnSystemTheme;
            Closed += (s, e) => SystemEvents.UserPreferenceChanged -= OnSystemTheme;
        }

        void OnSystemTheme(object sender, UserPreferenceChangedEventArgs e)
        {
            Dispatcher.BeginInvoke(new Action(() => SetTheme(Resources, theme)));
        }

        void BuildShell()
        {
            shell.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(203) });
            shell.ColumnDefinitions.Add(new ColumnDefinition());
            shell.RowDefinitions.Add(new RowDefinition { Height = new GridLength(47) });
            shell.RowDefinitions.Add(new RowDefinition());
            shell.RowDefinitions.Add(new RowDefinition { Height = new GridLength(67) });
            Paint(shell, BackgroundProperty, Surface);
            var frame = PanelBorder(null, Line, 12);
            frame.Child = shell;
            Content = frame;

            var titleBar = new DockPanel { Margin = new Thickness(15, 0, 11, 0), LastChildFill = true };
            titleBar.Background = Brushes.Transparent;
            titleBar.MouseLeftButtonDown += (s, e) => { if (e.LeftButton == MouseButtonState.Pressed) DragMove(); };
            var controls = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            themeButton = Button("主题 · 系统", false, ThemeMenu, true);
            controls.Children.Add(themeButton);
            var close = Button("×", false, Close, true);
            close.FontSize = 18; close.Width = 34; close.Margin = new Thickness(7, 0, 0, 0);
            AutomationProperties.SetName(close, "关闭安装器");
            controls.Children.Add(close);
            DockPanel.SetDock(controls, Dock.Right);
            titleBar.Children.Add(controls);
            var title = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            title.Children.Add(Logo(21));
            var titleText = Text("FileMind 安装器", 12, Ink, true);
            titleText.Margin = new Thickness(8, 1, 0, 0);
            title.Children.Add(titleText);
            titleBar.Children.Add(title);
            Put(shell, titleBar, 0, 0, 2);

            var rail = PanelBorder(Rail, Line, 0);
            rail.BorderThickness = new Thickness(0, 1, 1, 0);
            var railInner = new DockPanel { Margin = new Thickness(18, 23, 18, 16) };
            versionLabel.Margin = new Thickness(9, 0, 0, 0);
            DockPanel.SetDock(versionLabel, Dock.Bottom);
            railInner.Children.Add(versionLabel);
            railInner.Children.Add(navigation);
            rail.Child = railInner;
            Put(shell, rail, 1, 0);

            scroll = new ScrollViewer { Content = page, VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled };
            var body = PanelBorder(null, Line, 0);
            body.BorderThickness = new Thickness(0, 1, 0, 0);
            body.Child = scroll;
            Put(shell, body, 1, 1);

            var footer = PanelBorder(Surface, Line, 0);
            footer.BorderThickness = new Thickness(0, 1, 0, 0);
            var actions = new DockPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(24, 0, 24, 0) };
            DockPanel.SetDock(primary, Dock.Right);
            actions.Children.Add(primary);
            actions.Children.Add(secondary);
            footer.Child = actions;
            Put(shell, footer, 2, 0, 2);
        }

        static void Put(Grid grid, UIElement child, int row, int col, int span = 1)
        {
            Grid.SetRow(child, row); Grid.SetColumn(child, col); Grid.SetColumnSpan(child, span);
            grid.Children.Add(child);
        }

        static Image Logo(int size)
        {
            var image = new Image { Width = size, Height = size, Stretch = Stretch.Uniform };
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Brand.png"))
            {
                var bitmap = new BitmapImage();
                bitmap.BeginInit(); bitmap.CacheOption = BitmapCacheOption.OnLoad; bitmap.StreamSource = stream; bitmap.EndInit();
                bitmap.Freeze();
                image.Source = bitmap;
            }
            return image;
        }

        void ThemeMenu()
        {
            var menu = new ContextMenu();
            Paint(menu, Control.BackgroundProperty, Surface);
            Paint(menu, Control.BorderBrushProperty, Line);
            var themes = new[] { "跟随系统", "浅色", "深色" };
            for (int i = 0; i < themes.Length; i++)
            {
                int selected = i;
                var item = new MenuItem { Header = themes[i], IsCheckable = true, IsChecked = i == theme };
                Paint(item, Control.ForegroundProperty, Ink);
                item.Click += (s, e) => { theme = selected; SetTheme(Resources, theme); themeButton.Content = "主题 · " + (theme == 0 ? "系统" : themes[theme]); };
                menu.Items.Add(item);
            }
            menu.PlacementTarget = themeButton;
            menu.IsOpen = true;
        }

        void GetVersions() { user = Installation.Find(false); machine = Installation.Find(true); }
        Installed Selected { get { return choices.Machine ? machine : user; } }

        void ConfigureScope(bool all, bool remember)
        {
            if (remember && location != null) choices.Path = location.Text;
            if (remember && choices.Machine == all) return;
            choices.Machine = all;
            var existing = Selected;
            choices.Path = existing == null || String.IsNullOrWhiteSpace(existing.Path) ? Installation.DefaultPath(all) : existing.Path;
            choices.Desktop = existing != null && existing.Desktop;
            choices.Start = existing == null || existing.Start;
        }

        void SetPage(Screen screen, FrameworkElement body)
        {
            current = screen;
            primary.Children.Clear(); secondary.Children.Clear(); navigation.Children.Clear();
            int stage = Math.Min((int)screen, choices.Remove ? 3 : 4);
            if (screen == Screen.Complete) stage = 4;
            if (screen == Screen.Error || screen == Screen.Cancelled) stage = 3;
            var titles = choices.Remove ? new[] { "欢迎", "卸载选项", "环境检查", "卸载进度", "完成" } : labels;
            for (int i = 0; i < titles.Length; i++)
            {
                bool selected = i == stage, done = i < stage;
                var row = PanelBorder(selected ? Soft : Rail, null, 9);
                row.Margin = new Thickness(0, 0, 0, 5);
                var panel = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(9, 7, 7, 7) };
                var symbol = PanelBorder(done ? Soft : selected ? Primary : Surface, done || selected ? null : Line, 12);
                symbol.Width = 22; symbol.Height = 22;
                var number = Text(done ? "✓" : (i + 1).ToString(CultureInfo.InvariantCulture), 11,
                    selected ? White : done ? Accent : Muted, true);
                number.VerticalAlignment = VerticalAlignment.Center; number.HorizontalAlignment = HorizontalAlignment.Center;
                symbol.Child = number;
                panel.Children.Add(symbol);
                var label = Text(titles[i], 13, selected ? Accent : done ? Ink : Muted, selected);
                label.Margin = new Thickness(10, 0, 0, 0); label.VerticalAlignment = VerticalAlignment.Center;
                panel.Children.Add(label);
                row.Child = panel; navigation.Children.Add(row);
            }
            page.Content = body;
            scroll.ScrollToTop();
            Enter(body);
        }

        static StackPanel Body(double top = 25)
        {
            return new StackPanel { Margin = new Thickness(33, top, 33, 20) };
        }

        static void LineOf(StackPanel pane, string value, double size, string color = Ink, bool strong = false, double after = 0)
        {
            var line = Text(value, size, color, strong); line.Margin = new Thickness(0, 0, 0, after); pane.Children.Add(line);
        }

        void SecondaryAction(string label, Action action) { secondary.Children.Add(Button(label, false, action)); }
        Button PrimaryAction(string label, Action action, bool preferred = true)
        {
            var control = Button(label, preferred, action);
            control.Margin = new Thickness(8, 0, 0, 0);
            control.IsDefault = preferred;
            primary.Children.Add(control);
            return control;
        }

        void ShowWelcome()
        {
            choices.Remove = false; choices.Purge = false;
            var pane = Body(31);
            var tile = PanelBorder(Soft, Line, 16);
            tile.Width = 76; tile.Height = 76; tile.HorizontalAlignment = HorizontalAlignment.Left;
            var logo = Logo(50);
            tile.Child = logo; tile.Margin = new Thickness(0, 0, 0, 19); pane.Children.Add(tile);
            LineOf(pane, "安装 FileMind", 35, Ink, true, 3);
            LineOf(pane, "版本 " + BuildInfo.Version, 12, Accent, true, 15);
            LineOf(pane, "在 Windows 上查看、分析和管理本地文件与存储空间。", 15, Muted, false, 18);
            var existing = user ?? machine;
            if (existing != null)
                LineOf(pane, "已检测到 FileMind " + (existing.Version ?? "") + (existing.Machine ? " · 所有用户" : " · 当前用户")
                    + (existing.Legacy ? " · 旧版安装器" : ""), 13, Muted);
            SetPage(Screen.Welcome, pane);
            Enter(logo, 280, 6);
            if (existing != null && !existing.Legacy) SecondaryAction("卸载 FileMind", () => ShowRemove(existing));
            else if (existing != null) SecondaryAction("已安装的应用", () => LaunchLink("ms-settings:appsfeatures"));
            else SecondaryAction("取消", Close);
            PrimaryAction("继续", ShowConfig);
        }

        void ShowConfig()
        {
            choices.Remove = false;
            var pane = Body(16);
            LineOf(pane, "安装选项", 25, Ink, true, 3);
            LineOf(pane, "选择安装范围、目录与快捷方式。", 13, Muted, false, 10);
            var scope = new StackPanel { Orientation = Orientation.Horizontal };
            var forMe = Button("仅当前用户", !choices.Machine, () => { SaveOptions(); ConfigureScope(false, true); ShowConfig(); }, true);
            var all = Button("所有用户", choices.Machine, () => { SaveOptions(); ConfigureScope(true, true); ShowConfig(); }, true);
            all.Margin = new Thickness(7, 0, 0, 0);
            scope.Children.Add(forMe); scope.Children.Add(all); pane.Children.Add(scope);
            var note = Text(choices.Machine ? "所有用户均可使用，安装时需要管理员授权。" : "应用安装在当前账户下，无需管理员授权。", 12, Muted);
            note.Margin = new Thickness(0, 5, 0, 10); pane.Children.Add(note);
            LineOf(pane, "安装目录", 12, Ink, true, 4);
            var path = new DockPanel();
            var browse = Button("浏览…", false, ChoosePath, true);
            browse.Height = 34; browse.Margin = new Thickness(7, 0, 0, 0);
            DockPanel.SetDock(browse, Dock.Right); path.Children.Add(browse);
            location = new TextBox { Text = choices.Path, Height = 34, VerticalContentAlignment = VerticalAlignment.Center,
                FontSize = 12, BorderThickness = new Thickness(1), Padding = new Thickness(8, 0, 8, 0) };
            AutomationProperties.SetName(location, "安装目录");
            Paint(location, Control.ForegroundProperty, Ink);
            Paint(location, Control.BackgroundProperty, Surface);
            Paint(location, Control.BorderBrushProperty, Line);
            path.Children.Add(location); pane.Children.Add(path);
            var info = Text(SpacePreview(location.Text), 11, Muted);
            info.Margin = new Thickness(0, 6, 0, 4); pane.Children.Add(info);
            location.TextChanged += (s, e) => info.Text = SpacePreview(location.Text);
            var shortcuts = new StackPanel { Orientation = Orientation.Horizontal };
            var desktop = Check("桌面快捷方式", choices.Desktop);
            desktop.Margin = new Thickness(0, 0, 19, 0);
            var start = Check("开始菜单快捷方式", choices.Start);
            desktop.Checked += (s, e) => choices.Desktop = true;
            desktop.Unchecked += (s, e) => choices.Desktop = false;
            start.Checked += (s, e) => choices.Start = true;
            start.Unchecked += (s, e) => choices.Start = false;
            shortcuts.Children.Add(desktop); shortcuts.Children.Add(start); pane.Children.Add(shortcuts);
            if (Selected != null)
                LineOf(pane, Selected.Legacy ? "检测到旧版安装。可在 Windows「已安装的应用」中卸载并保留数据。" :
                    "已安装 " + Selected.Version + "，将沿用现有目录和应用数据。", 11, Accent, true);
            location.IsReadOnly = Selected != null;
            browse.IsEnabled = Selected == null;
            SetPage(Screen.Configure, pane);
            SecondaryAction("返回", ShowWelcome);
            PrimaryAction("检查环境", () => { SaveOptions(); BeginCheck(); });
        }

        void SaveOptions() { if (location != null) choices.Path = location.Text.Trim(); }

        static string SpacePreview(string full)
        {
            try
            {
                if (full.Length >= 3 && full[1] == ':' && full[2] == '\\')
                {
                    var drive = new DriveInfo(Path.GetPathRoot(full));
                    if (drive.DriveType == DriveType.Fixed && drive.IsReady) return "目标磁盘可用 " + Size(drive.AvailableFreeSpace);
                }
            }
            catch (ArgumentException) { }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return "选择本机磁盘以检查可用空间。";
        }

        static string Size(long value)
        {
            return value >= 1073741824L ? (value / 1073741824d).ToString("0.0") + " GB"
                : (value / 1048576d).ToString("0") + " MB";
        }

        void ChoosePath()
        {
            Confirm("选择安装目录", "在 Windows 文件夹选择器中选择专用于 FileMind 的文件夹。", "打开文件夹选择器", () =>
            {
                using (var dialog = new System.Windows.Forms.FolderBrowserDialog())
                {
                    dialog.Description = "选择 FileMind 安装目录";
                    dialog.ShowNewFolderButton = true;
                    if (Directory.Exists(location.Text)) dialog.SelectedPath = location.Text;
                    if (dialog.ShowDialog(new FormsOwner(window)) == System.Windows.Forms.DialogResult.OK)
                        location.Text = dialog.SelectedPath;
                }
            });
        }

        void ShowRemove(Installed existing)
        {
            choices.Machine = existing.Machine; choices.Path = existing.Path; choices.Remove = true; choices.Purge = false;
            var pane = Body(33);
            LineOf(pane, "卸载 FileMind", 30, Ink, true, 7);
            LineOf(pane, "已安装版本 " + existing.Version, 13, Accent, true, 14);
            LineOf(pane, "Windows 将移除程序和已登记的快捷方式。默认保留当前账户的设置、AI 凭据和应用数据。", 14, Muted, false, 18);
            var erase = Check("卸载后彻底删除当前账户的 FileMind 数据", false);
            pane.Children.Add(erase);
            SetPage(Screen.Configure, pane);
            SecondaryAction("返回", ShowWelcome);
            PrimaryAction("继续卸载", () =>
            {
                if (erase.IsChecked != true) { BeginCheck(); return; }
                Confirm("永久删除 FileMind 数据？", "删除范围包括当前账户的设置、AI 凭据、索引、缓存以及清理隔离副本。隔离区中的文件将无法从 FileMind 恢复。",
                    "确认永久删除", () => { choices.Purge = true; BeginCheck(); });
            });
        }

        async void BeginCheck()
        {
            work = new CancellationTokenSource();
            var token = work.Token;
            var pane = Body();
            LineOf(pane, "环境检查", 27, Ink, true, 8);
            LineOf(pane, "正在检查安装目录、磁盘空间及 WebView2。", 14, Muted);
            SetPage(Screen.Check, pane);
            busy = true;
            PrimaryAction("停止检查", () => work.Cancel(), false);
            try
            {
                log = Installation.NewLog();
                var plan = await Task.Run(() => Installation.Check(choices, token));
                token.ThrowIfCancellationRequested();
                ShowCheck(plan);
            }
            catch (OperationCanceledException) { ShowCancelled(); }
            catch (Exception error)
            {
                if (log != null) Installation.WriteLog(log, error.Message);
                ShowError(error);
            }
            finally { busy = false; work.Dispose(); work = null; }
        }

        void ShowCheck(Plan plan)
        {
            var pane = Body(21);
            LineOf(pane, choices.Remove ? "可以卸载" : "可以开始安装", 26, Ink, true, 11);
            var summary = PanelBorder(Rail, Line, 10);
            var entries = new StackPanel { Margin = new Thickness(14, 11, 14, 10) };
            LineOf(entries, plan.Path, 13, Ink, true, 3);
            LineOf(entries, choices.Machine ? "所有用户 · Windows 可能显示 UAC 提示" : "仅当前用户", 12, Muted, false, 5);
            if (!choices.Remove)
            {
                LineOf(entries, "可用 " + Size(plan.Free) + " · 本盘预留 " + Size(plan.Required), 12, Muted, false, 3);
                LineOf(entries, plan.RuntimeNeeded ? "WebView2 缺失，将使用内置离线包安装。" : "已检测到 WebView2 运行环境。", 12, Muted, false, 3);
                LineOf(entries, plan.Existing == null ? "首次安装 · " + BuildInfo.Version :
                    plan.Existing.Version == BuildInfo.Version ? "修复当前版本 · " + BuildInfo.Version :
                    "覆盖升级 · " + plan.Existing.Version + "  →  " + BuildInfo.Version, 12, Accent, true);
            }
            else LineOf(entries, choices.Purge ? "已确认删除当前账户的应用数据。" : "将保留应用数据。", 12, Accent, true);
            summary.Child = entries; pane.Children.Add(summary);
            SetPage(Screen.Check, pane);
            SecondaryAction("返回", BackToConfig);
            PrimaryAction(choices.Remove ? "卸载" : "安装 FileMind", BeginInstall);
        }

        async void BeginInstall()
        {
            var pane = Body(24);
            LineOf(pane, choices.Remove ? "正在卸载 FileMind" : "正在安装 FileMind", 26, Ink, true, 9);
            currentTask = Text("正在准备 Windows 安装事务", 13, Muted);
            AutomationProperties.SetName(currentTask, "当前任务");
            pane.Children.Add(currentTask);
            progress = new ProgressTrack { Margin = new Thickness(0, 13, 0, 3) };
            AutomationProperties.SetName(progress, "安装进度");
            pane.Children.Add(progress);
            progressValue = Text("等待进度", 11, Muted);
            progressValue.HorizontalAlignment = HorizontalAlignment.Right;
            pane.Children.Add(progressValue);
            progressRows.Clear();
            for (int i = choices.Remove ? 2 : 0; i < steps.Length; i++)
            {
                var row = Text("○   " + steps[i], 13, Muted);
                row.Margin = new Thickness(0, 3, 0, 1);
                progressRows.Add((Step)i, row);
                pane.Children.Add(row);
            }
            SetPage(Screen.Install, pane);
            SecondaryAction("打开日志", OpenLog);
            PrimaryAction("取消", RequestStop, false);
            busy = true; work = new CancellationTokenSource();
            var token = work.Token;
            try
            {
                var receiver = new Progress<Update>(RenderUpdate);
                var callback = (IProgress<Update>)receiver;
                var result = await Task.Run(() => Installation.Run(choices, log, window, token, callback.Report));
                ShowComplete(result);
            }
            catch (OperationCanceledException) { ShowCancelled(); }
            catch (Win32Exception error) { if (error.NativeErrorCode == 1223) ShowCancelled(); else ShowError(error); }
            catch (Exception error) { ShowError(error); }
            finally { busy = false; work.Dispose(); work = null; }
        }

        void RenderUpdate(Update update)
        {
            if (current != Screen.Install) return;
            currentTask.Text = update.Task;
            TextBlock row;
            if (progressRows.TryGetValue(update.Step, out row))
            {
                string next = (update.Done ? "✓   " : update.Rollback ? "↶   " : "●   ") + steps[(int)update.Step];
                if (row.Text != next)
                {
                    row.Text = next;
                    Paint(row, TextBlock.ForegroundProperty, update.Done ? Success : Accent);
                    Enter(row, Fast, 2);
                }
            }
            progress.Set(update.Fraction, update.Rollback);
            progressValue.Text = update.Fraction.HasValue ? update.Fraction.Value.ToString("P0") + " · 当前步骤" : "等待当前步骤完成";
        }

        void RequestStop()
        {
            if (work == null || work.IsCancellationRequested) return;
            Confirm("取消当前操作？", "Windows Installer 将在可安全停止时取消事务，并尝试恢复原状态。正在安装的 WebView2 需要先结束。",
                "确认取消", () => { if (busy && work != null) work.Cancel(); });
        }

        void ShowComplete(InstallResult result)
        {
            CloseOverlay();
            var pane = Body(31);
            pane.Children.Add(ResultMark(true));
            LineOf(pane, choices.Remove ? "已卸载 FileMind" : "FileMind 已安装", 30, Ink, true, 5);
            LineOf(pane, result.Restart ? "请重启 Windows 以完成操作。" : choices.Remove
                ? (choices.Purge ? "卸载事务已完成。" : "你的 FileMind 应用数据已保留。")
                : "FileMind " + BuildInfo.Version + " 已就绪。", 14, Muted, false, 8);
            if (result.PurgeError != null) LineOf(pane, "部分数据未能删除。" + result.PurgeError, 13, Danger, true);
            SetPage(Screen.Complete, pane);
            SecondaryAction("打开日志", OpenLog);
            if (result.Executable != null && !result.Restart)
                PrimaryAction("启动 FileMind", () =>
                {
                    try
                    {
                        Process.Start(new ProcessStartInfo(result.Executable) {
                            WorkingDirectory = Path.GetDirectoryName(result.Executable), UseShellExecute = true });
                        Dismiss();
                    }
                    catch (Exception error) { ShowError(error); }
                });
            PrimaryAction("关闭", Dismiss, result.Executable == null || result.Restart);
        }

        void ShowError(Exception error)
        {
            CloseOverlay();
            var pane = Body(23); pane.Children.Add(ResultMark(false));
            LineOf(pane, choices.Remove ? "卸载未完成" : "安装未完成", 28, Ink, true, 6);
            string message = error is UnauthorizedAccessException ? "权限不足。请检查目录权限，或在环境检查中选择正确的安装范围。" : error.Message;
            LineOf(pane, message, 14, Muted);
            SetPage(Screen.Error, pane);
            SecondaryAction("打开日志", OpenLog);
            PrimaryAction("返回选项", BackToConfig);
        }

        void ShowCancelled()
        {
            CloseOverlay();
            var pane = Body(41);
            LineOf(pane, "操作已取消", 30, Ink, true, 8);
            LineOf(pane, "已停止当前操作。可以返回修改选项，或查看安装日志。", 14, Muted);
            SetPage(Screen.Cancelled, pane);
            SecondaryAction("打开日志", OpenLog); PrimaryAction("返回选项", BackToConfig);
        }

        void BackToConfig()
        {
            GetVersions();
            if (!choices.Remove) ShowConfig();
            else if (Selected != null) ShowRemove(Selected);
            else ShowWelcome();
        }

        void OpenLog()
        {
            if (String.IsNullOrEmpty(log)) return;
            LaunchLink(File.Exists(log + ".msi.log") ? log + ".msi.log" : File.Exists(log) ? log : Path.GetDirectoryName(log));
        }

        void LaunchLink(string target)
        {
            try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
            catch (Exception e) { Confirm("无法打开", e.Message, "关闭", () => { }); }
        }

        void Confirm(string title, string detail, string action, Action execute)
        {
            CloseOverlay();
            restoreFocus = Keyboard.FocusedElement;
            var veil = new Grid { Background = new SolidColorBrush(Color.FromArgb(88, 13, 17, 25)) };
            var card = PanelBorder(Surface, Line, 14);
            card.Width = 390; card.HorizontalAlignment = HorizontalAlignment.Center; card.VerticalAlignment = VerticalAlignment.Center;
            var body = new StackPanel { Margin = new Thickness(22) };
            LineOf(body, title, 21, Ink, true, 6); LineOf(body, detail, 13, Muted, false, 15);
            var actions = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var cancel = Button("返回", false, CloseOverlay);
            var yes = Button(action, true, () => { CloseOverlay(); execute(); });
            yes.Margin = new Thickness(8, 0, 0, 0);
            actions.Children.Add(cancel); actions.Children.Add(yes); body.Children.Add(actions);
            card.Child = body; veil.Children.Add(card); overlay = veil;
            KeyboardNavigation.SetTabNavigation(card, KeyboardNavigationMode.Cycle);
            Grid.SetRowSpan(veil, 3);
            Put(shell, veil, 0, 0, 2);
            Enter(card, 200, 7);
            cancel.Focus();
        }

        void CloseOverlay()
        {
            if (overlay == null) return;
            shell.Children.Remove(overlay); overlay = null;
            if (restoreFocus != null) Keyboard.Focus(restoreFocus);
            restoreFocus = null;
        }

        void HandleClose(object sender, CancelEventArgs e)
        {
            if (allowClose || !busy) return;
            e.Cancel = true;
            if (current == Screen.Check && work != null) work.Cancel();
            else RequestStop();
        }

        void Dismiss() { allowClose = true; Close(); }

        sealed class FormsOwner : System.Windows.Forms.IWin32Window
        {
            public IntPtr Handle { get; private set; }
            public FormsOwner(IntPtr handle) { Handle = handle; }
        }

        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
    }

    internal sealed class ProgressTrack : Grid
    {
        readonly Border track, fill;
        double value;
        public ProgressTrack()
        {
            Height = 8;
            track = PanelBorder(Track, null, 4);
            fill = PanelBorder(Accent, null, 4);
            fill.HorizontalAlignment = HorizontalAlignment.Left;
            fill.Width = 0;
            Children.Add(track); Children.Add(fill);
            SizeChanged += (s, e) => Apply(false);
        }

        public void Set(double? target, bool rollback)
        {
            value = target.GetValueOrDefault();
            Paint(fill, Border.BackgroundProperty, rollback ? Danger : Accent);
            Apply(target.HasValue && Animate);
        }

        void Apply(bool animate)
        {
            double old = fill.Width;
            fill.BeginAnimation(WidthProperty, null);
            fill.Width = value * ActualWidth;
            if (!animate) return;
            var motion = Motion(old, fill.Width, 170);
            motion.FillBehavior = System.Windows.Media.Animation.FillBehavior.Stop;
            fill.BeginAnimation(WidthProperty, motion);
        }
    }
}
