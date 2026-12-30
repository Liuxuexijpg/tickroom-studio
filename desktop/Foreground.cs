// Built on Windows using the .NET Framework compiler. This helper accepts a single
// fixed operation over stdin. It does not ask for window text or enumerate windows.
using System;
using System.Diagnostics;
using System.Text;
using System.Runtime.InteropServices;

internal static class Foreground {
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    static string AppName() {
        IntPtr window = GetForegroundWindow();
        if (window == IntPtr.Zero) return "";
        uint id;
        if (GetWindowThreadProcessId(window, out id) == 0 || id == 0) return "";
        try {
            using (Process p = Process.GetProcessById((int)id)) {
                return p.ProcessName.Replace("\r","").Replace("\n","");
            }
        } catch (Exception) { return ""; }
    }
    public static int Main(string[] args) {
        if (args.Length != 0) return 1;
        Console.OutputEncoding = new UTF8Encoding(false);
        string command;
        while ((command = Console.ReadLine()) != null) {
            if (command == "ping") Console.WriteLine("ready");
            else if (command == "sample") Console.WriteLine(AppName());
            else return 1;
        }
        return 0;
    }
}
