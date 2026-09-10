using System.Runtime.InteropServices;
using System.Text.Json;

namespace DMForge.Launcher;

internal static class Program
{
    private delegate bool ConsoleControlHandler(ConsoleControlType controlType);
    private enum ConsoleControlType : uint { CtrlC = 0, CtrlBreak = 1, CtrlClose = 2, CtrlLogoff = 5, CtrlShutdown = 6 }

    [DllImport("Kernel32")]
    private static extern bool SetConsoleCtrlHandler(ConsoleControlHandler? handler, bool add);

    private static readonly CancellationTokenSource Shutdown = new();
    private static readonly ManualResetEventSlim ShutdownComplete = new(false);
    private static readonly ConsoleControlHandler NativeHandler = HandleConsoleControl;

    public static async Task<int> Main(string[] args)
    {
        var dataRoot = ValueAfter(args, "--data-root");
        var noBrowser = args.Contains("--no-browser", StringComparer.OrdinalIgnoreCase);
        var exitAfterReady = args.Contains("--exit-after-ready", StringComparer.OrdinalIgnoreCase);
        var runtimeCheck = args.Contains("--runtime-check", StringComparer.OrdinalIgnoreCase);
        var paths = RuntimePaths.Resolve(dataRoot);
        paths.EnsureUserDirectories();
        var log = new LauncherLog(paths);
        var version = File.Exists(paths.VersionFile) ? File.ReadAllText(paths.VersionFile).Trim() : "unknown";

        using var mutex = new Mutex(true, "Local\\DMForge.Standalone.Runtime", out var ownsMutex);
        if (!ownsMutex)
        {
            await TryOpenExistingAsync(paths, log, !noBrowser);
            return 0;
        }

        Console.Title = $"DM Forge v{version}";
        Console.CancelKeyPress += (_, eventArgs) => { eventArgs.Cancel = true; Shutdown.Cancel(); };
        SetConsoleCtrlHandler(NativeHandler, true);
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Shutdown.Cancel();
        await File.WriteAllTextAsync(paths.PidFile, Environment.ProcessId.ToString());

        try
        {
            Console.WriteLine($"DM Forge v{version}");
            Console.WriteLine();
            var config = AppConfig.LoadOrCreate(paths.ConfigFile);
            if (runtimeCheck)
            {
                await RuntimeDiagnostics.RunAsync(paths, log);
                return 0;
            }

            await using var host = new LauncherHost(paths, log, config, !noBrowser, exitAfterReady);
            await host.RunAsync(Shutdown.Token);
            return 0;
        }
        catch (OperationCanceledException)
        {
            log.Info("Shutdown requested.");
            return 0;
        }
        catch (Exception error)
        {
            log.Error("DM Forge could not start: " + error.Message);
            log.Error("See " + paths.LauncherLog);
            if (!Console.IsInputRedirected)
            {
                Console.WriteLine("Press any key to close.");
                Console.ReadKey(true);
            }
            return 1;
        }
        finally
        {
            if (File.Exists(paths.PidFile)) File.Delete(paths.PidFile);
            SetConsoleCtrlHandler(NativeHandler, false);
            ShutdownComplete.Set();
        }
    }

    private static bool HandleConsoleControl(ConsoleControlType _)
    {
        Shutdown.Cancel();
        ShutdownComplete.Wait(TimeSpan.FromSeconds(40));
        return true;
    }

    private static string? ValueAfter(string[] args, string option)
    {
        var index = Array.FindIndex(args, value => value.Equals(option, StringComparison.OrdinalIgnoreCase));
        if (index < 0) return null;
        if (index + 1 >= args.Length) throw new ArgumentException(option + " requires a path.");
        return args[index + 1];
    }

    private static async Task TryOpenExistingAsync(RuntimePaths paths, LauncherLog log, bool openBrowser)
    {
        try
        {
            var config = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(paths.ConfigFile));
            if (config is not null && config.ApplicationPort > 0)
            {
                var url = $"http://127.0.0.1:{config.ApplicationPort}";
                using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
                var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(90);
                while (DateTime.UtcNow < deadline)
                {
                    try
                    {
                        using var response = await http.GetAsync(url + "/api/health");
                        if (response.IsSuccessStatusCode)
                        {
                            if (openBrowser) LauncherHost.OpenBrowser(url);
                            log.Info("An existing healthy DM Forge instance was detected" +
                                (openBrowser ? "; opened its browser URL." : "."));
                            return;
                        }
                    }
                    catch (HttpRequestException) { }
                    catch (TaskCanceledException) { }
                    await Task.Delay(500);
                }
            }
        }
        catch { }
        log.Error("DM Forge is already starting or running, but it did not become healthy within 90 seconds.");
    }
}
