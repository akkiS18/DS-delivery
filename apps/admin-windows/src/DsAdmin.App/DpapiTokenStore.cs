using System.IO;
using System.Security.Cryptography;
using System.Text;
using DsAdmin.Core;

namespace DsAdmin.App;

/// <summary>The session, readable only by this Windows user on this computer.</summary>
public sealed class DpapiTokenStore : ITokenStore
{
    private readonly string _path = Path.Combine(AppPaths.Data, "session.bin");

    public string? Load()
    {
        try { return File.Exists(_path) ? Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(_path), null, DataProtectionScope.CurrentUser)) : null; }
        catch (Exception e) when (e is CryptographicException or IOException or UnauthorizedAccessException) { AppPaths.Log("session unreadable: " + e.GetType().Name); return null; }
    }

    public void Save(string token)
    {
        try
        {
            Directory.CreateDirectory(AppPaths.Data);
            File.WriteAllBytes(_path, ProtectedData.Protect(Encoding.UTF8.GetBytes(token), null, DataProtectionScope.CurrentUser));
        }
        catch (Exception e) when (e is CryptographicException or IOException or UnauthorizedAccessException) { AppPaths.Log("session not saved: " + e.GetType().Name); }
    }

    public void Clear()
    {
        try { File.Delete(_path); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { AppPaths.Log("session not removed: " + e.GetType().Name); }
    }
}
