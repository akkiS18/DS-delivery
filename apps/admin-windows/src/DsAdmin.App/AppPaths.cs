using System.IO;
using System.Reflection;

namespace DsAdmin.App;

public static class AppPaths
{
#if DEBUG
    /// <summary>Developer builds only: another data folder and a local test server, so a test never touches the real account.</summary>
    public static string? TestFolder => Environment.GetEnvironmentVariable("DS_TEST_DATA");
    private static string? TestServer => TestFolder == null ? null : Environment.GetEnvironmentVariable("DS_TEST_API");
#else
    public static string? TestFolder => null;
    private static string? TestServer => null;
#endif
    public static string Server => TestServer ?? "https://api.sultonxoja.uz";

    /// <summary>%LOCALAPPDATA%\DsAdmin: the session (DPAPI), the place of the window, the browser part, a short log.</summary>
    public static string Data { get; } = TestFolder ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DsAdmin");
    public static string Prefs => Path.Combine(Data, "prefs.json");
    public static string Web => Path.Combine(AppContext.BaseDirectory, "web");
    public static string Version { get; } = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "1.0.0";

    private static readonly object Gate = new();
    /// <summary>Errors of the program itself. Never an order, a phone number or an address of the server call.</summary>
    public static void Log(string text)
    {
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(Data);
                var file = new FileInfo(Path.Combine(Data, "app.log"));
                if (file is { Exists: true, Length: > 500_000 }) file.MoveTo(file.FullName + ".old", overwrite: true);
                File.AppendAllText(Path.Combine(Data, "app.log"), $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {text}{Environment.NewLine}");
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
}
