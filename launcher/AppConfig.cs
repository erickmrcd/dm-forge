using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace DMForge.Launcher;

internal sealed class AppConfig
{
    [JsonPropertyName("databasePort")]
    public int DatabasePort { get; set; }

    [JsonPropertyName("applicationPort")]
    public int ApplicationPort { get; set; }

    [JsonPropertyName("databasePassword")]
    public string DatabasePassword { get; set; } = "";

    [JsonPropertyName("initialized")]
    public bool Initialized { get; set; }

    [JsonPropertyName("version")]
    public int FormatVersion { get; set; } = 1;

    public static AppConfig LoadOrCreate(string path)
    {
        if (File.Exists(path))
        {
            var value = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(path));
            if (value is null || value.FormatVersion != 1 || string.IsNullOrWhiteSpace(value.DatabasePassword))
            {
                throw new InvalidOperationException("The private DM Forge configuration is invalid.");
            }
            return value;
        }

        return new AppConfig
        {
            DatabasePassword = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant()
        };
    }

    public void Save(string path)
    {
        var temporary = path + ".tmp";
        File.WriteAllText(
            temporary,
            JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        File.Move(temporary, path, true);
    }
}
