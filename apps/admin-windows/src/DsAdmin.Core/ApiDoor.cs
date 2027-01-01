using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace DsAdmin.Core;

/// <summary>Where the session of this computer is kept. Windows: DPAPI (DpapiTokenStore).</summary>
public interface ITokenStore
{
    string? Load();
    void Save(string token);
    void Clear();
}

/// <summary>Status 0 = no answer at all (no internet, too slow, or not our address). Body is JSON text or null.</summary>
public sealed record ApiReply(int Status, string? Body);

/// <summary>
/// The only way from the screens to the server. It goes to one host and one path family, adds the session itself, and takes the token out of the
/// sign-in answer: a script in the page can never read it or send it anywhere.
/// </summary>
public sealed class ApiDoor
{
    public const string Prefix = "/api/v1/admin/";
    private const string Verify = Prefix + "auth/verify";
    private const string RequestCode = Prefix + "auth/request-code";
    private static readonly HashSet<string> Methods = ["GET", "POST", "PUT", "PATCH", "DELETE"];
    /// <summary>The server takes 3 MB at most and the page shrinks every picture first: anything bigger is a mistake.</summary>
    public const int PictureMax = 3 * 1024 * 1024;
    private static readonly HashSet<string> Pictures = ["image/jpeg", "image/png", "image/webp"];

    private readonly HttpClient _http;
    private readonly ITokenStore _store;
    private readonly Uri _base;
    private readonly string _device;
    private volatile string? _token;

    public ApiDoor(HttpMessageHandler handler, ITokenStore store, string baseUrl, string version, string device)
    {
        _http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(20) };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd($"DS-Admin-Windows/{version}");
        _store = store;
        _base = new Uri(baseUrl);
        _device = device.Length > 100 ? device[..100] : device;
        _token = store.Load();
    }

    /// <summary>A redirect must not carry the session to another host, so none is followed.</summary>
    public static HttpMessageHandler Handler() => new SocketsHttpHandler
    {
        AllowAutoRedirect = false, UseCookies = false, AutomaticDecompression = DecompressionMethods.All,
        ConnectTimeout = TimeSpan.FromSeconds(8), PooledConnectionLifetime = TimeSpan.FromMinutes(10),
    };

    public bool SignedIn => _token != null;

    public void SignOut()
    {
        _token = null;
        _store.Clear();
    }

    /// <summary>The address to call, or null when it is not one of ours after everything in it has been resolved.</summary>
    public Uri? Resolve(string path)
    {
        if (!path.StartsWith(Prefix, StringComparison.Ordinal) || path.Contains('\\') || path.Contains('#')) return null;
        if (!Uri.TryCreate(_base, path, out var uri)) return null;
        var clean = Uri.UnescapeDataString(uri.AbsolutePath);
        return uri.Scheme == _base.Scheme && uri.Authority == _base.Authority && uri.UserInfo.Length == 0
            && clean.StartsWith(Prefix, StringComparison.Ordinal) && !clean.Contains("..") && !clean.Contains('\\') && !clean.Contains("//") ? uri : null;
    }

    public async Task<ApiReply> CallAsync(string method, string path, string? body, CancellationToken cancel = default)
    {
        if (!Methods.Contains(method) || Resolve(path) is not { } uri) return new ApiReply(0, null);
        var verify = uri.AbsolutePath == Verify;
        var signIn = verify || uri.AbsolutePath == RequestCode;
        try
        {
            using var request = new HttpRequestMessage(new HttpMethod(method), uri);
            if (!signIn && _token is { } token) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            if (body != null && method != "GET") request.Content = new StringContent(verify ? WithDevice(body) : body, Encoding.UTF8, "application/json");
            using var response = await _http.SendAsync(request, cancel);
            var status = (int)response.StatusCode;
            var text = AsJson(await response.Content.ReadAsStringAsync(cancel));
            return verify && status == 200 ? TakeToken(text) : new ApiReply(status, text);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException)
        {
            return new ApiReply(0, null);
        }
    }

    /// <summary>A picture as the raw body of a PUT, the way the phone sends it. [data] is base64: a message from the page is text.</summary>
    public async Task<ApiReply> UploadAsync(string path, string type, string data, CancellationToken cancel = default)
    {
        if (!Pictures.Contains(type) || data.Length > PictureMax / 3 * 4 + 4 || Resolve(path) is not { } uri || _token is not { } token) return new ApiReply(0, null);
        byte[] bytes;
        try { bytes = Convert.FromBase64String(data); }
        catch (FormatException) { return new ApiReply(0, null); }
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Put, uri) { Content = new ByteArrayContent(bytes) };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Content.Headers.ContentType = new MediaTypeHeaderValue(type);
            using var response = await _http.SendAsync(request, cancel);
            return new ApiReply((int)response.StatusCode, AsJson(await response.Content.ReadAsStringAsync(cancel)));
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException)
        {
            return new ApiReply(0, null);
        }
    }

    /// <summary>A picture only an administrator may see (a slide that is still off), as a data: address; null when there is none.</summary>
    public async Task<string?> PictureAsync(string path, CancellationToken cancel = default)
    {
        if (Resolve(path) is not { } uri || _token is not { } token) return null;
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, uri);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await _http.SendAsync(request, cancel);
            var type = response.Content.Headers.ContentType?.MediaType;
            if (!response.IsSuccessStatusCode || type == null || !Pictures.Contains(type)) return null;
            var bytes = await response.Content.ReadAsByteArrayAsync(cancel);
            return bytes.Length > PictureMax ? null : $"data:{type};base64,{Convert.ToBase64String(bytes)}";
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException)
        {
            return null;
        }
    }

    /// <summary>The address of the live line, with the session put into the handshake; null when signed out.</summary>
    internal Uri? PrepareLive(System.Net.WebSockets.ClientWebSocketOptions options)
    {
        if (_token is not { } token || Resolve(LiveLine.Path) is not { } uri) return null;
        options.SetRequestHeader("Authorization", "Bearer " + token);
        return new UriBuilder(uri) { Scheme = uri.Scheme == "https" ? "wss" : "ws" }.Uri;
    }

    private string WithDevice(string body)
    {
        var o = JsonNode.Parse(body)!.AsObject();
        o["deviceName"] = _device;
        return o.ToJsonString();
    }

    private ApiReply TakeToken(string? text)
    {
        var token = text == null ? null : JsonNode.Parse(text)?["accessToken"]?.GetValue<string>();
        if (string.IsNullOrEmpty(token)) return new ApiReply(502, null);
        _token = token;
        _store.Save(token);
        return new ApiReply(200, """{"signedIn":true}""");
    }

    /// <summary>A proxy may answer with an HTML page: the screens only ever get JSON.</summary>
    private static string? AsJson(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        try { using var _ = JsonDocument.Parse(text); return text; }
        catch (JsonException) { return null; }
    }
}
