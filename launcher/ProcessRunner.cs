using System.Diagnostics;

namespace DMForge.Launcher;

internal sealed record ProcessResult(int ExitCode, string StandardOutput, string StandardError);

internal static class ProcessRunner
{
    public static async Task<ProcessResult> RunAsync(
        string executable,
        IEnumerable<string> arguments,
        string workingDirectory,
        IReadOnlyDictionary<string, string?>? environment,
        TimeSpan timeout,
        LauncherLog log,
        bool logOutput = true,
        bool captureOutput = true)
    {
        var start = new ProcessStartInfo
        {
            FileName = executable,
            WorkingDirectory = workingDirectory,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            RedirectStandardOutput = captureOutput,
            RedirectStandardError = captureOutput
        };
        foreach (var argument in arguments) start.ArgumentList.Add(argument);
        if (environment is not null)
        {
            foreach (var item in environment) start.Environment[item.Key] = item.Value;
        }

        using var process = new Process { StartInfo = start };
        if (!process.Start()) throw new InvalidOperationException($"Could not start {Path.GetFileName(executable)}.");
        var outputTask = captureOutput ? process.StandardOutput.ReadToEndAsync() : Task.FromResult("");
        var errorTask = captureOutput ? process.StandardError.ReadToEndAsync() : Task.FromResult("");
        using var cancellation = new CancellationTokenSource(timeout);
        try
        {
            await process.WaitForExitAsync(cancellation.Token);
        }
        catch (OperationCanceledException)
        {
            try { process.Kill(true); } catch { }
            throw new TimeoutException($"{Path.GetFileName(executable)} exceeded its {timeout.TotalSeconds:0}-second timeout.");
        }

        var output = await outputTask;
        var error = await errorTask;
        if (logOutput)
        {
            foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries)) log.Info(line.TrimEnd());
            foreach (var line in error.Split('\n', StringSplitOptions.RemoveEmptyEntries)) log.Info(line.TrimEnd());
        }
        return new ProcessResult(process.ExitCode, output, error);
    }
}
