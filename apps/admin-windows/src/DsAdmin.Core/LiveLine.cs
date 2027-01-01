using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace DsAdmin.Core;

/// <summary>
/// Couriers' points from the server as they come (/api/v1/admin/courier-live). The page cannot open it itself: it has neither the internet nor the
/// session. Only an addition: the page still asks for the whole list every 10 seconds.
/// </summary>
public sealed class LiveLine(ApiDoor door, Action<string, double, double> heard)
{
    public const string Path = ApiDoor.Prefix + "courier-live";
    private const int MessageMax = 4 * 1024;

    /// <summary>2, 4, 8 ... 60 seconds between two tries.</summary>
    public static TimeSpan Pause(int failures) => TimeSpan.FromSeconds(Math.Min(60, 2 << Math.Clamp(failures - 1, 0, 5)));

    /// <summary>Runs until cancelled. Signed out = it only waits.</summary>
    public async Task RunAsync(CancellationToken stop)
    {
        var failures = 0;
        while (!stop.IsCancellationRequested)
        {
            if (door.SignedIn && await ListenAsync(stop)) failures = 0;
            failures++;
            try { await Task.Delay(door.SignedIn ? Pause(failures) : Pause(1), stop); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>One connection, until it ends. True when the server had let us in.</summary>
    public async Task<bool> ListenAsync(CancellationToken stop)
    {
        using var ws = new ClientWebSocket();
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
        if (door.PrepareLive(ws.Options) is not { } uri) return false;
        var open = false;
        try
        {
            using (var slow = CancellationTokenSource.CreateLinkedTokenSource(stop))
            {
                slow.CancelAfter(TimeSpan.FromSeconds(10));
                await ws.ConnectAsync(uri, slow.Token);
            }
            open = true;
            var buffer = new byte[MessageMax];
            while (true)
            {
                var size = 0;
                WebSocketReceiveResult part;
                do
                {
                    if (size == buffer.Length) return true; // nothing of ours is this long
                    part = await ws.ReceiveAsync(new ArraySegment<byte>(buffer, size, buffer.Length - size), stop);
                    size += part.Count;
                } while (!part.EndOfMessage);
                // The session ended meanwhile: nothing more is shown.
                if (part.MessageType == WebSocketMessageType.Close || !door.SignedIn) return true;
                if (Read(Encoding.UTF8.GetString(buffer, 0, size)) is { } p) heard(p.Id, p.Lat, p.Lng);
            }
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or IOException or HttpRequestException)
        {
            return open;
        }
    }

    public static (string Id, double Lat, double Lng)? Read(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var r = doc.RootElement;
            return r.ValueKind == JsonValueKind.Object && r.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String
                && r.TryGetProperty("lat", out var lat) && lat.ValueKind == JsonValueKind.Number && r.TryGetProperty("lng", out var lng) && lng.ValueKind == JsonValueKind.Number
                ? (id.GetString()!, lat.GetDouble(), lng.GetDouble()) : null;
        }
        catch (JsonException) { return null; }
    }
}
