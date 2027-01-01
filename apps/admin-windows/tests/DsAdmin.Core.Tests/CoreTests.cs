using System.Net;
using DsAdmin.Core;

namespace DsAdmin.Core.Tests;

public sealed class ApiDoorTests
{
    private sealed class Memory(string? token = null) : ITokenStore
    {
        public string? Token = token;
        public string? Load() => Token;
        public void Save(string t) => Token = t;
        public void Clear() => Token = null;
    }

    private sealed class Server(Func<HttpRequestMessage, string, HttpResponseMessage> answer) : HttpMessageHandler
    {
        public readonly List<(string Method, string Url, string? Auth, string Body)> Calls = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken c)
        {
            var body = r.Content == null ? "" : await r.Content.ReadAsStringAsync(c);
            Calls.Add((r.Method.Method, r.RequestUri!.ToString(), r.Headers.Authorization?.ToString(), body));
            return answer(r, body);
        }
    }

    private static HttpResponseMessage Json(int status, string body) => new((HttpStatusCode)status) { Content = new StringContent(body) };
    private static ApiDoor Door(HttpMessageHandler h, ITokenStore s) => new(h, s, "https://api.test", "1.0.0", "Kompyuter");

    [Theory]
    [InlineData("https://evil.test/api/v1/admin/today")]
    [InlineData("//evil.test/api/v1/admin/today")]
    [InlineData("/api/v1/miniapp/orders")]
    [InlineData("/api/v1/admin/../restaurant/orders")]
    [InlineData("/api/v1/admin/%2e%2e/restaurant/orders")]
    [InlineData("/api/v1/admin/x%2f..%2f..%2frestaurant")]
    [InlineData("/api/v1/admin/..\\restaurant")]
    public async Task Never_leaves_the_admin_part_of_our_server(string path)
    {
        var server = new Server((_, _) => Json(200, "{}"));
        Assert.Equal(0, (await Door(server, new Memory("secret")).CallAsync("GET", path, null)).Status);
        Assert.Empty(server.Calls);
    }

    [Fact]
    public async Task The_token_stays_in_Windows()
    {
        var store = new Memory();
        var server = new Server((r, _) => r.RequestUri!.AbsolutePath.EndsWith("verify") ? Json(200, """{"accessToken":"secret","expiresAt":"2027-01-31"}""") : Json(200, """{"a":1}"""));
        var door = Door(server, store);
        var reply = await door.CallAsync("POST", "/api/v1/admin/auth/verify", """{"telegramUserId":"1","code":"111111"}""");
        Assert.Equal("""{"signedIn":true}""", reply.Body);
        Assert.Equal("secret", store.Token);
        Assert.Null(server.Calls[0].Auth);
        Assert.Contains("\"deviceName\":\"Kompyuter\"", server.Calls[0].Body);
        Assert.Equal("""{"a":1}""", (await door.CallAsync("GET", "/api/v1/admin/today?q=a%20b", null)).Body);
        Assert.Equal("Bearer secret", server.Calls[1].Auth);
        door.SignOut();
        await door.CallAsync("GET", "/api/v1/admin/today", null);
        Assert.Null(server.Calls[2].Auth);
        Assert.Null(store.Token);
    }

    [Fact]
    public async Task A_wrong_code_signs_nobody_in()
    {
        var store = new Memory();
        var reply = await Door(new Server((_, _) => Json(401, """{"error":"INVALID_CODE"}""")), store).CallAsync("POST", "/api/v1/admin/auth/verify", "{}");
        Assert.Equal((401, """{"error":"INVALID_CODE"}"""), (reply.Status, reply.Body));
        Assert.Null(store.Token);
    }

    [Fact]
    public async Task No_internet_and_html_pages_are_answers_too()
    {
        var down = Door(new Server((_, _) => throw new HttpRequestException("no route")), new Memory("t"));
        Assert.Equal(new ApiReply(0, null), await down.CallAsync("GET", "/api/v1/admin/today", null));
        var proxy = Door(new Server((_, _) => Json(502, "<html>")), new Memory("t"));
        Assert.Equal(new ApiReply(502, null), await proxy.CallAsync("GET", "/api/v1/admin/today", null));
        Assert.True(proxy.SignedIn);
    }

    [Fact]
    public async Task Unknown_methods_are_not_sent()
    {
        var server = new Server((_, _) => Json(200, "{}"));
        Assert.Equal(0, (await Door(server, new Memory("t")).CallAsync("TRACE", "/api/v1/admin/today", null)).Status);
        Assert.Empty(server.Calls);
    }

    [Fact]
    public async Task A_picture_goes_as_it_is_and_only_to_our_server()
    {
        string? type = null;
        var server = new Server((r, _) => { type = r.Content?.Headers.ContentType?.MediaType; return Json(200, """{"ok":true,"version":2}"""); });
        var door = Door(server, new Memory("secret"));
        var reply = await door.UploadAsync("/api/v1/admin/restaurants/r1/image", "image/jpeg", Convert.ToBase64String("abc"u8.ToArray()));
        Assert.Equal((200, """{"ok":true,"version":2}"""), (reply.Status, reply.Body));
        Assert.Equal(("PUT", "https://api.test/api/v1/admin/restaurants/r1/image", "Bearer secret", "abc"), server.Calls[0]);
        Assert.Equal("image/jpeg", type);
        foreach (var (path, kind, data) in new[] { ("/api/v1/restaurant/image", "image/jpeg", "YWJj"), ("/api/v1/admin/x", "text/html", "YWJj"), ("/api/v1/admin/x", "image/png", "not base64!"), ("/api/v1/admin/x", "image/png", new string('A', ApiDoor.PictureMax * 2)) })
            Assert.Equal(new ApiReply(0, null), await door.UploadAsync(path, kind, data));
        Assert.Single(server.Calls);
        Assert.Equal(0, (await Door(server, new Memory()).UploadAsync("/api/v1/admin/x", "image/png", "YWJj")).Status);
        Assert.Single(server.Calls);
    }

    [Fact]
    public async Task Only_a_picture_comes_back_as_a_picture()
    {
        HttpResponseMessage File(string type) { var c = new ByteArrayContent("abc"u8.ToArray()); c.Headers.ContentType = new(type); return new(HttpStatusCode.OK) { Content = c }; }
        Assert.Equal("data:image/webp;base64,YWJj", await Door(new Server((_, _) => File("image/webp")), new Memory("t")).PictureAsync("/api/v1/admin/promo/banners/b/image"));
        Assert.Null(await Door(new Server((_, _) => File("text/html")), new Memory("t")).PictureAsync("/api/v1/admin/promo/banners/b/image"));
        Assert.Null(await Door(new Server((_, _) => Json(404, "{}")), new Memory("t")).PictureAsync("/api/v1/admin/promo/banners/b/image"));
    }
}

public sealed class MessageAndPrefsTests
{
    [Fact]
    public void Reads_the_page_and_ignores_rubbish()
    {
        var m = PageMessage.Read("""{"id":3,"kind":"notices","list":[{"key":"a","red":true,"icon":"warn","title":"T","detail":"D","orderCode":null,"until":null}]}""")!;
        Assert.Equal((3, "notices"), (m.Id, m.Kind));
        Assert.Equal(new NoticeCard("a", true, "warn", "T", "D", null), Assert.Single(m.Notices()));
        foreach (var bad in new[] { "", "[]", "1", "{}", """{"id":"x","kind":"api"}""", """{"id":1}""" }) Assert.Null(PageMessage.Read(bad));
        Assert.Equal("""{"id":3,"result":{"status":200,"body":{"a":1}}}""", PageMessage.Answer(3, new ApiReply(200, """{"a":1}""")));
        Assert.Equal("""{"id":3,"result":{"status":0,"body":null}}""", PageMessage.Answer(3, new ApiReply(0, null)));
        Assert.Equal("""{"id":4,"result":{"signedIn":true}}""", PageMessage.Answer(4, new { SignedIn = true }));
    }

    [Fact]
    public void Remembers_the_window_and_survives_a_broken_file()
    {
        var path = Path.Combine(Directory.CreateTempSubdirectory("dsadmin").FullName, "prefs.json");
        Assert.Null(Prefs.Load(path).SeenNews);
        new Prefs { Left = 10, Top = 20, SeenNews = ["n1"] }.Save(path);
        Assert.Equal(["n1"], Prefs.Load(path).SeenNews!);
        File.WriteAllText(path, "{half");
        Assert.Equal(1360, Prefs.Load(path).Width);
    }

    [Fact]
    public void A_window_on_an_unplugged_monitor_comes_back()
    {
        var p = new Prefs { Left = 2000, Top = 100 };
        Assert.False(p.Fits(0, 0, 1920, 1080));
        Assert.True(p.Fits(0, 0, 3840, 1080));
        Assert.False(new Prefs().Fits(0, 0, 1920, 1080));
    }
}

public sealed class SaveNameTests
{
    [Theory]
    [InlineData("DS-buyurtmalar-2027-01-01.csv", "DS-buyurtmalar-2027-01-01.csv")]
    [InlineData("..\\..\\Windows\\a.exe", "Windowsa.exe.csv")]
    [InlineData("C:/x/y.csv", "Cxy.csv")]
    [InlineData(" . ", "DS jadval.csv")]
    [InlineData(null, "DS jadval.csv")]
    public void Is_a_plain_table_name(string? given, string expected) => Assert.Equal(expected, SaveName.Clean(given));
}
