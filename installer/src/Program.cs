using System;
using System.IO;
using System.Threading;
using System.Windows;

namespace FileMindSetup
{
    internal static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            Mutex mutex;
            try { mutex = new Mutex(false, @"Global\FileMindSetup.AppFileMindDesktop.v1"); }
            catch (UnauthorizedAccessException) { return AlreadyRunning(); }
            using (mutex)
            {
                bool acquired;
                try { acquired = mutex.WaitOne(0); }
                catch (AbandonedMutexException) { acquired = true; }
                if (!acquired) return AlreadyRunning();
                try
                {
#if TEST_BUILD
                    if (args.Length >= 3 && args[0] == "--engine-test") return Test(args);
#endif
                    var app = new Application();
                    app.ShutdownMode = ShutdownMode.OnMainWindowClose;
                    return app.Run(new Wizard());
                }
                finally { mutex.ReleaseMutex(); }
            }
        }

        static int AlreadyRunning()
        {
            MessageBox.Show("FileMind 安装器已经在运行。", "FileMind", MessageBoxButton.OK, MessageBoxImage.Information);
            return 1618;
        }

#if TEST_BUILD
        static int Test(string[] args)
        {
            var choices = new Choices {
                Path = args[2], Start = true, Remove = args[1] == "remove",
                InjectCancel = Array.IndexOf(args, "cancel") >= 0,
                InjectFailure = Array.IndexOf(args, "fail") >= 0,
                Machine = Array.IndexOf(args, "machine") >= 0,
                Desktop = Array.IndexOf(args, "desktop") >= 0
            };
            string log = args.Length > 3 ? Path.GetFullPath(args[3]) : Installation.NewLog();
            try
            {
                var result = Installation.Run(choices, log, IntPtr.Zero, CancellationToken.None,
                    update => Installation.WriteLog(log, update.Step + " " + update.Task));
                return result.Restart ? 3010 : 0;
            }
            catch (OperationCanceledException) { return 1602; }
            catch (InstallError error) { return (int)error.Code; }
            catch (Exception error)
            {
                Installation.WriteLog(log, error.ToString());
                return 1;
            }
        }
#endif
    }
}
