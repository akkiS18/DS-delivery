using System.Text.Json;

namespace DsAdmin.Core;

/// <summary>Small things this computer remembers. Nothing secret: the session is in DpapiTokenStore.</summary>
public sealed class Prefs
{
    public double? Left { get; set; }
    public double? Top { get; set; }
    public double Width { get; set; } = 1360;
    public double Height { get; set; } = 820;
    public bool Maximized { get; set; } = true;
    /// <summary>null = never signed in here: old news must not flood the screen on the first day.</summary>
    public List<string>? SeenNews { get; set; }

    public static Prefs Load(string path)
    {
        try { return File.Exists(path) ? JsonSerializer.Deserialize<Prefs>(File.ReadAllText(path)) ?? new Prefs() : new Prefs(); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return new Prefs(); }
    }

    /// <summary>Written beside and swapped in, so a power cut cannot leave half a file. A full disk must not close the program.</summary>
    public void Save(string path)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path + ".tmp", JsonSerializer.Serialize(this));
            File.Move(path + ".tmp", path, overwrite: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>The place of the window, only when enough of its top is on a screen that still exists (a second monitor may be unplugged).</summary>
    public bool Fits(double screenLeft, double screenTop, double screenWidth, double screenHeight) =>
        Left is { } l && Top is { } t && l + Width > screenLeft + 200 && l < screenLeft + screenWidth - 200 && t >= screenTop - 8 && t < screenTop + screenHeight - 100;
}
