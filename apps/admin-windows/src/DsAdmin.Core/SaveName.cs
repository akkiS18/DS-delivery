namespace DsAdmin.Core;

/// <summary>The file name the page proposes: a plain name, never a path.</summary>
public static class SaveName
{
    private static readonly char[] Bad = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

    public static string Clean(string? name)
    {
        var s = new string((name ?? "").Where(c => c >= ' ' && !Bad.Contains(c)).ToArray()).Trim(' ', '.');
        if (s.EndsWith(".csv", StringComparison.OrdinalIgnoreCase)) s = s[..^4].TrimEnd(' ', '.');
        return (s.Length == 0 ? "DS jadval" : s[..Math.Min(s.Length, 100)]) + ".csv";
    }
}
