using Microsoft.Win32;

namespace DsAdmin.App;

public static class Autostart
{
    private const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string Name = "DsAdmin";

    public static bool IsOn()
    {
        try { using var key = Registry.CurrentUser.OpenSubKey(Run); return key?.GetValue(Name) != null; }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException) { return false; }
    }

    public static void Set(bool on)
    {
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(Run);
            if (on) key.SetValue(Name, $"\"{Environment.ProcessPath}\" --minimized"); else key.DeleteValue(Name, false);
        }
        catch (Exception e) when (e is System.Security.SecurityException or UnauthorizedAccessException or System.IO.IOException) { AppPaths.Log("autostart: " + e.GetType().Name); }
    }
}
