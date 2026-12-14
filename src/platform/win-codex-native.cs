// Codex Prism — Official OpenAI Codex MSIX Process Verification & Lossless Launcher
// Licensed under GPL-3.0-only (Ported cleanly without modifying any official binaries or packages)
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;

public static class CodexPrismNative {
    public const string ThemeArguments = "--remote-debugging-port=0 --remote-debugging-address=127.0.0.1";
    static string relativeExecutable = Path.Combine("app", "ChatGPT.exe");

    public static string ProcessName {
        get { return Path.GetFileNameWithoutExtension(relativeExecutable); }
    }

    public static void ConfigureExecutable(string relative) {
        if (String.IsNullOrWhiteSpace(relative) || Path.IsPathRooted(relative))
            throw new InvalidDataException("Invalid application executable.");
        string norm = relative.Replace('/', '\\');
        if (Array.IndexOf(norm.Split('\\'), "..") >= 0 || !norm.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Invalid application executable.");
        relativeExecutable = norm;
    }

    [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IActivationManager {
        [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string id, [MarshalAs(UnmanagedType.LPWStr)] string args, uint flags, out uint pid);
        [PreserveSig] int ActivateForFile([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr items, [MarshalAs(UnmanagedType.LPWStr)] string verb, out uint pid);
        [PreserveSig] int ActivateForProtocol([MarshalAs(UnmanagedType.LPWStr)] string id, IntPtr items, out uint pid);
    }

    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFullName(IntPtr process, ref uint length, StringBuilder name);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref uint length, StringBuilder name);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetPackagePathByFullName(string name, ref uint length, StringBuilder path);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref uint length);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("iphlpapi.dll", SetLastError = true)] static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int family, int tableClass, uint reserved);

    [StructLayout(LayoutKind.Sequential)]
    struct TcpRow { public uint State, LocalAddress, LocalPort, RemoteAddress, RemotePort, Pid; }

    public static uint Launch(string aumid, string args) {
        object instance = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")));
        try {
            uint pid;
            int result = ((IActivationManager)instance).ActivateApplication(aumid, args ?? "", 2, out pid);
            Marshal.ThrowExceptionForHR(result);
            return pid;
        } finally {
            Marshal.FinalReleaseComObject(instance);
        }
    }

    public static string PackageName(uint pid) { return ProcessValue(pid, false); }
    public static string PackageFamily(uint pid) { return ProcessValue(pid, true); }

    public static string DefaultBrowserProfile(string family) {
        string packaged = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Packages", family, "LocalCache", "Roaming", "Codex", "web", "Codex"
        );
        string ordinary = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "Codex", "web", "Codex"
        );
        if (Directory.Exists(packaged) || !Directory.Exists(ordinary)) return packaged;
        return ordinary;
    }

    static string ProcessValue(uint pid, bool family) {
        IntPtr handle = OpenProcess(0x1000, false, pid);
        if (handle == IntPtr.Zero) return null;
        try {
            uint length = 0;
            int error = family ? GetPackageFamilyName(handle, ref length, null) : GetPackageFullName(handle, ref length, null);
            if (error != 122) return null;
            var value = new StringBuilder((int)length);
            error = family ? GetPackageFamilyName(handle, ref length, value) : GetPackageFullName(handle, ref length, value);
            return error == 0 ? value.ToString() : null;
        } finally {
            CloseHandle(handle);
        }
    }

    public static bool IsOfficialProcess(uint pid, string family) {
        if (pid == 0 || String.IsNullOrEmpty(family)) return false;
        if (!String.Equals(PackageFamily(pid), family, StringComparison.OrdinalIgnoreCase)) return false;
        string package = PackageName(pid);
        if (package == null) return false;
        uint length = 0;
        if (GetPackagePathByFullName(package, ref length, null) != 122) return false;
        var root = new StringBuilder((int)length);
        if (GetPackagePathByFullName(package, ref length, root) != 0) return false;
        IntPtr handle = OpenProcess(0x1000, false, pid);
        if (handle == IntPtr.Zero) return false;
        try {
            var path = new StringBuilder(32768);
            length = 32768;
            return QueryFullProcessImageName(handle, 0, path, ref length)
                && String.Equals(Path.Combine(root.ToString(), relativeExecutable), path.ToString(), StringComparison.OrdinalIgnoreCase);
        } finally {
            CloseHandle(handle);
        }
    }

    public static uint ListenerPid(int port) {
        int size = 0;
        if (GetExtendedTcpTable(IntPtr.Zero, ref size, false, 2, 3, 0) != 122) return 0;
        IntPtr table = Marshal.AllocHGlobal(size);
        try {
            if (GetExtendedTcpTable(table, ref size, false, 2, 3, 0) != 0) return 0;
            int count = Marshal.ReadInt32(table);
            int rowSize = Marshal.SizeOf(typeof(TcpRow));
            for (int i = 0; i < count; i++) {
                var row = (TcpRow)Marshal.PtrToStructure(IntPtr.Add(table, 4 + i * rowSize), typeof(TcpRow));
                int rowPort = (int)(((row.LocalPort & 255) << 8) | ((row.LocalPort >> 8) & 255));
                if (rowPort == port && new IPAddress(row.LocalAddress).Equals(IPAddress.Loopback)) return row.Pid;
            }
            return 0;
        } finally {
            Marshal.FreeHGlobal(table);
        }
    }

    public static int OfficialMainProcessCount(string family) {
        int count = 0;
        foreach (var process in Process.GetProcessesByName(ProcessName)) {
            using (process) {
                try {
                    if (!process.HasExited && IsOfficialProcess((uint)process.Id, family)) count++;
                } catch {}
            }
        }
        return count;
    }

    public static bool VerifyPortOwner(int port, string family) {
        if (port < 1 || port > 65535) return false;
        uint pid = ListenerPid(port);
        return pid != 0 && IsOfficialProcess(pid, family);
    }
}
