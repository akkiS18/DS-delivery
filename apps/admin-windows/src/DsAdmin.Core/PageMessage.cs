using System.Text.Json;

namespace DsAdmin.Core;

/// <summary>One card at the side of the screen (same shape as Notice in admin-desktop/core/problems.ts).</summary>
public sealed record NoticeCard(string Key, bool Red, string Icon, string Title, string Detail, string? OrderCode, NoticeChat? Chat = null);
public sealed record NoticeChat(string Kind, string Id);

/// <summary>What the page says to Windows: {id, kind, ...}. id 0 = no answer expected.</summary>
public sealed record PageMessage(int Id, string Kind, JsonElement Data)
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    public static PageMessage? Read(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            return r.ValueKind == JsonValueKind.Object && r.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.Number && id.TryGetInt32(out var n) && r.TryGetProperty("kind", out var k) && k.ValueKind == JsonValueKind.String
                ? new PageMessage(n, k.GetString()!, r.Clone()) : null;
        }
        catch (JsonException) { return null; }
    }

    public string? Text(string name) => Data.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    public bool Flag(string name) => Data.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;
    public List<NoticeCard> Notices() => Data.TryGetProperty("list", out var v) && v.ValueKind == JsonValueKind.Array ? v.Deserialize<List<NoticeCard>>(Web) ?? [] : [];
    public List<string> Keys() => Data.TryGetProperty("keys", out var v) && v.ValueKind == JsonValueKind.Array ? v.Deserialize<List<string>>(Web) ?? [] : [];

    public static string Answer(int id, object? result) => JsonSerializer.Serialize(new { id, result }, Web);
    /// <summary>The server's JSON goes through as it came, without being parsed into objects and back.</summary>
    public static string Answer(int id, ApiReply r) => $"{{\"id\":{id},\"result\":{{\"status\":{r.Status},\"body\":{r.Body ?? "null"}}}}}";
}
