using System.Text.RegularExpressions;

namespace DMForge.Launcher;

internal sealed partial class LauncherLog
{
    private const long MaximumLogBytes = 5 * 1024 * 1024;
    private readonly string _path;
    private readonly object _gate = new();

    public LauncherLog(RuntimePaths paths)
    {
        _path = paths.LauncherLog;
        foreach (var log in new[]
        {
            paths.LauncherLog,
            paths.ServerLog,
            paths.PostgresLog,
            paths.PdfWorkerLog
        })
        {
            Rotate(log);
        }
    }

    public void Status(string message)
    {
        Console.WriteLine(message);
        Write("INFO", message);
    }

    public void Info(string message) => Write("INFO", message);

    public void Error(string message)
    {
        Console.Error.WriteLine(message);
        Write("ERROR", message);
    }

    private void Write(string level, string message)
    {
        var safe = DatabaseUrlRegex().Replace(message, "postgresql://[redacted]");
        lock (_gate)
        {
            File.AppendAllText(_path, $"{DateTimeOffset.Now:O} [{level}] {safe}{Environment.NewLine}");
        }
    }

    private static void Rotate(string path)
    {
        if (!File.Exists(path) || new FileInfo(path).Length <= MaximumLogBytes) return;
        var previous = path + ".1";
        if (File.Exists(previous)) File.Delete(previous);
        File.Move(path, previous);
    }

    [GeneratedRegex(@"postgres(?:ql)?://[^\s]+", RegexOptions.IgnoreCase)]
    private static partial Regex DatabaseUrlRegex();
}
