using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

namespace FileMindSetup
{
    internal static class ProfilePurge
    {
        public static void Delete(IEnumerable<string> folders)
        {
            var roots = folders.Distinct(StringComparer.OrdinalIgnoreCase).Where(Directory.Exists).ToArray();
            foreach (string root in roots)
            {
                RejectLink(root);
                Inspect(root);
            }
            foreach (string root in roots) Erase(root);
            DeleteCredentials();
        }

        static void RejectLink(string path)
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("检测到重解析点，已停止删除：" + path);
        }

        static void Inspect(string directory)
        {
            foreach (string entry in Directory.EnumerateFileSystemEntries(directory))
            {
                RejectLink(entry);
                if (Directory.Exists(entry)) Inspect(entry);
            }
        }

        static void Erase(string directory)
        {
            RejectLink(directory);
            foreach (string entry in Directory.EnumerateFileSystemEntries(directory))
            {
                RejectLink(entry);
                if (Directory.Exists(entry)) Erase(entry);
                else File.Delete(entry);
            }
            Directory.Delete(directory, false);
        }

        static void DeleteCredentials()
        {
            uint count;
            IntPtr entries;
            if (!CredEnumerate("ai:*", 0, out count, out entries))
            {
                int error = Marshal.GetLastWin32Error();
                if (error == 1168) return;
                throw new Win32Exception(error);
            }
            try
            {
                for (int i = 0; i < count; i++)
                {
                    var ptr = Marshal.ReadIntPtr(entries, i * IntPtr.Size);
                    var credential = (CredentialHeader)Marshal.PtrToStructure(ptr, typeof(CredentialHeader));
                    string target = Marshal.PtrToStringUni(credential.Target);
                    if (credential.Type == 1 && target != null && target.StartsWith("ai:", StringComparison.Ordinal) &&
                        target.EndsWith(".FileMind", StringComparison.Ordinal) &&
                        !CredDelete(target, 1, 0) && Marshal.GetLastWin32Error() != 1168)
                        throw new Win32Exception(Marshal.GetLastWin32Error());
                }
            }
            finally { CredFree(entries); }
        }

        [StructLayout(LayoutKind.Sequential)]
        struct CredentialHeader { public uint Flags, Type; public IntPtr Target; }
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool CredEnumerate(string filter, uint flags, out uint count, out IntPtr entries);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool CredDelete(string target, uint type, uint flags);
        [DllImport("advapi32.dll")] static extern void CredFree(IntPtr entries);
    }
}
