using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using DsAdmin.Core;

namespace DsAdmin.Core.Tests;

public sealed class LiveLineTests
{
    private sealed class Memory(string? token) : ITokenStore
    {
        public string? Load() => token;
        public void Save(string t) { }
        public void Clear() { }
    }

    private static ApiDoor Door(int port, string? token) => new(new SocketsHttpHandler(), new Memory(token), $"http://127.0.0.1:{port}", "1.0.0", "Kompyuter");

    [Theory]
    [InlineData("""{"id":"c1","lat":40.5,"lng":65.25,"heading":null,"at":"x"}""", true)]
    [InlineData("""{"ok":true}""", false)]
    [InlineData("""{"id":1,"lat":40.5,"lng":65.25}""", false)]
    [InlineData("""{"id":"c1","lat":"40","lng":65.25}""", false)]
    [InlineData("[]", false)]
    [InlineData("<html>", false)]
    public void Only_points_are_read(string text, bool point) => Assert.Equal(point ? ("c1", 40.5, 65.25) : null, LiveLine.Read(text));

    [Fact]
    public void Tries_again_more_and_more_seldom() => Assert.Equal([2, 4, 8, 16, 32, 60, 60], Enumerable.Range(1, 7).Select(n => LiveLine.Pause(n).TotalSeconds));

    [Fact]
    public async Task Goes_to_the_one_address_with_the_session_in_the_header_and_hands_points_over()
    {
        var probe = new TcpListener(IPAddress.Loopback, 0);
        probe.Start();
        var port = ((IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        using var server = new HttpListener();
        server.Prefixes.Add($"http://127.0.0.1:{port}/");
        server.Start();
        string? path = null, auth = null;
        var serving = Task.Run(async () =>
        {
            var c = await server.GetContextAsync();
            (path, auth) = (c.Request.RawUrl, c.Request.Headers["Authorization"]);
            var ws = (await c.AcceptWebSocketAsync(null)).WebSocket;
            foreach (var t in new[] { """{"ok":true}""", """{"id":"c1","lat":40.5,"lng":65.25}""" })
                await ws.SendAsync(Encoding.UTF8.GetBytes(t), WebSocketMessageType.Text, true, CancellationToken.None);
            await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, CancellationToken.None);
        });
        var heard = new List<(string, double, double)>();
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        Assert.True(await new LiveLine(Door(port, "secret"), (id, lat, lng) => heard.Add((id, lat, lng))).ListenAsync(stop.Token));
        await serving;
        Assert.Equal([("c1", 40.5, 65.25)], heard);
        Assert.Equal("/api/v1/admin/courier-live", path);
        Assert.Equal("Bearer secret", auth);
    }

    [Fact]
    public async Task Signed_out_or_no_server_is_no_line()
    {
        Assert.False(await new LiveLine(Door(1, null), (_, _, _) => { }).ListenAsync(CancellationToken.None));
        Assert.False(await new LiveLine(Door(1, "secret"), (_, _, _) => { }).ListenAsync(CancellationToken.None));
    }
}
