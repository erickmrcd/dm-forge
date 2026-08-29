using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

namespace DMForge.Launcher;

internal sealed class LauncherHost : IAsyncDisposable
{
    private static readonly TimeSpan DatabaseTimeout = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan MigrationTimeout = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan ServerTimeout = TimeSpan.FromSeconds(90);
    private readonly RuntimePaths _paths;
    private readonly LauncherLog _log;
    private readonly bool _openBrowser;
    private readonly bool _exitAfterReady;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(3) };
    private readonly object _serverLogGate = new();
    private AppConfig _config;
    private Process? _server;
    private bool _postgresStarted;
    private string _shutdownToken = "";

    public LauncherHost(RuntimePaths paths, LauncherLog log, AppConfig config, bool openBrowser, bool exitAfterReady)
    {
        _paths = paths;
        _log = log;
        _config = config;
        _openBrowser = openBrowser;
        _exitAfterReady = exitAfterReady;
    }

    private string AppUrl => $"http://127.0.0.1:{_config.ApplicationPort}";

    private Dictionary<string, string?> CommonEnvironment()
    {
        var escapedPassword = Uri.EscapeDataString(_config.DatabasePassword);
        return new Dictionary<string, string?>
        {
            ["DATABASE_URL"] = $"postgresql://dmforge:{escapedPassword}@127.0.0.1:{_config.DatabasePort}/dmforge?schema=public",
            ["DMFORGE_PACKAGED"] = "1",
            ["DMFORGE_APP_ROOT"] = _paths.AppRoot,
            ["DMFORGE_APP_DATA"] = _paths.AppData,
            ["DMFORGE_RUNTIME"] = _paths.RuntimeRoot,
            ["DMFORGE_PDF_WORKER_EXE"] = _paths.PdfWorker,
            ["DMFORGE_TESSERACT_EXE"] = _paths.Tesseract,
            ["TESSDATA_PREFIX"] = _paths.Tessdata,
            ["PRIVATE_STORAGE_PATH"] = _paths.PrivateStorage,
            ["DMFORGE_SRD_DATA_PATH"] = Path.Combine(_paths.AppRoot, "data", "srd-5.1"),
            ["NEXT_TELEMETRY_DISABLED"] = "1",
            ["PRISMA_HIDE_UPDATE_MESSAGE"] = "1",
            ["CHECKPOINT_DISABLE"] = "1"
        };
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        ValidateRuntime();
        SelectPorts();
        _config.Save(_paths.ConfigFile);
        await StartDatabaseAsync(cancellationToken);
        await ApplyMigrationsAsync();
        await BootstrapSrdAsync();
        StartServer();
        await WaitForHealthAsync(cancellationToken);

        _config.Initialized = true;
        _config.Save(_paths.ConfigFile);
        _log.Status($"DM Forge is ready at {AppUrl}");
        if (_openBrowser) OpenBrowser(AppUrl);

        if (_exitAfterReady)
        {
            using var home = await _http.GetAsync(AppUrl + "/", cancellationToken);
            home.EnsureSuccessStatusCode();
            _log.Status("Runtime smoke request succeeded.");
            await Task.Delay(1_000, cancellationToken);
            ReportIdleWorkingSet();
            return;
        }

        _log.Status("Press O to open DM Forge, or Q to stop it cleanly.");
        while (!cancellationToken.IsCancellationRequested)
        {
            if (_server is null || _server.HasExited)
            {
                throw new InvalidOperationException("DM Forge stopped unexpectedly. See server.log.");
            }
            if (!await IsDatabaseRunningAsync())
            {
                throw new InvalidOperationException("The private PostgreSQL process stopped unexpectedly.");
            }
            if (!Console.IsInputRedirected && Console.KeyAvailable)
            {
                var key = Console.ReadKey(true).Key;
                if (key == ConsoleKey.O) OpenBrowser(AppUrl);
                if (key == ConsoleKey.Q) return;
            }
            await Task.Delay(1_000, cancellationToken);
        }
    }

    private void ValidateRuntime()
    {
        _log.Status("Checking packaged runtime...");
        var requiredFiles = new[]
        {
            _paths.Node,
            _paths.InitDb,
            _paths.PgCtl,
            _paths.PgIsReady,
            _paths.CreateDb,
            _paths.Psql,
            _paths.PdfWorker,
            _paths.Tesseract,
            Path.Combine(_paths.Tessdata, "eng.traineddata"),
            Path.Combine(_paths.Tessdata, "spa.traineddata"),
            Path.Combine(_paths.Tessdata, "osd.traineddata"),
            _paths.Server,
            _paths.BootstrapSrd,
            _paths.PrismaCli,
            _paths.PrismaConfig,
            _paths.PrismaSchema,
            _paths.VersionFile
        };
        var missing = requiredFiles.Where(file => !File.Exists(file)).Select(Path.GetFileName).ToArray();
        if (missing.Length > 0)
        {
            throw new FileNotFoundException("The DM Forge runtime is incomplete: " + string.Join(", ", missing));
        }
        if (!Directory.Exists(Path.Combine(_paths.ProgramRoot, "prisma", "migrations")))
        {
            throw new DirectoryNotFoundException("The Prisma migrations directory is missing.");
        }
    }

    private void SelectPorts()
    {
        if (_config.DatabasePort <= 0 || (!IsPortAvailable(_config.DatabasePort) && !DatabaseStatusSaysRunning()))
        {
            _config.DatabasePort = FindAvailablePort();
        }
        if (_config.ApplicationPort <= 0 || !IsPortAvailable(_config.ApplicationPort))
        {
            _config.ApplicationPort = FindAvailablePort();
        }
    }

    private async Task StartDatabaseAsync(CancellationToken cancellationToken)
    {
        var clusterExists = File.Exists(Path.Combine(_paths.Database, "PG_VERSION"));
        if (!clusterExists)
        {
            _log.Status("Initializing private PostgreSQL...");
            var passwordFile = Path.Combine(_paths.UserRuntime, "initdb-password.tmp");
            await File.WriteAllTextAsync(passwordFile, _config.DatabasePassword, cancellationToken);
            try
            {
                var result = await ProcessRunner.RunAsync(
                    _paths.InitDb,
                    new[]
                    {
                        "-D", _paths.Database,
                        "--username=dmforge",
                        "--pwfile=" + passwordFile,
                        "--auth-host=scram-sha-256",
                        "--auth-local=scram-sha-256",
                        "--encoding=UTF8",
                        "--locale=C"
                    },
                    _paths.ProgramRoot,
                    null,
                    DatabaseTimeout,
                    _log);
                EnsureSuccess(result, "PostgreSQL initialization failed");
            }
            finally
            {
                if (File.Exists(passwordFile)) File.Delete(passwordFile);
            }
        }

        ConfigurePostgres();
        if (!DatabaseStatusSaysRunning())
        {
            _log.Status("Starting private PostgreSQL...");
            var result = await ProcessRunner.RunAsync(
                _paths.PgCtl,
                new[] { "start", "-D", _paths.Database, "-l", _paths.PostgresLog, "-w", "-t", "60" },
                _paths.ProgramRoot,
                null,
                DatabaseTimeout + TimeSpan.FromSeconds(5),
                _log,
                logOutput: false,
                captureOutput: false);
            EnsureSuccess(result, "PostgreSQL failed to start");
            _postgresStarted = true;
        }
        else
        {
            _postgresStarted = true;
            _log.Info("Reusing the private PostgreSQL cluster already running for this data directory.");
        }

        await WaitForDatabaseAsync(cancellationToken);
        if (!await DatabaseExistsAsync())
        {
            var environment = new Dictionary<string, string?> { ["PGPASSWORD"] = _config.DatabasePassword };
            var result = await ProcessRunner.RunAsync(
                _paths.CreateDb,
                new[] { "-h", "127.0.0.1", "-p", _config.DatabasePort.ToString(), "-U", "dmforge", "dmforge" },
                _paths.ProgramRoot,
                environment,
                TimeSpan.FromSeconds(30),
                _log);
            EnsureSuccess(result, "Could not create the DM Forge database");
        }
    }

    private async Task<bool> DatabaseExistsAsync()
    {
        var result = await ProcessRunner.RunAsync(
            _paths.Psql,
            new[]
            {
                "-h", "127.0.0.1",
                "-p", _config.DatabasePort.ToString(),
                "-U", "dmforge",
                "-d", "postgres",
                "-tAc", "SELECT 1 FROM pg_database WHERE datname = 'dmforge'"
            },
            _paths.ProgramRoot,
            new Dictionary<string, string?> { ["PGPASSWORD"] = _config.DatabasePassword },
            TimeSpan.FromSeconds(30),
            _log,
            false);
        return result.ExitCode == 0 && result.StandardOutput.Trim() == "1";
    }

    private void ConfigurePostgres()
    {
        const string startMarker = "# DM FORGE MANAGED SETTINGS START";
        const string endMarker = "# DM FORGE MANAGED SETTINGS END";
        var configPath = Path.Combine(_paths.Database, "postgresql.conf");
        var text = File.ReadAllText(configPath);
        var start = text.IndexOf(startMarker, StringComparison.Ordinal);
        if (start >= 0)
        {
            var end = text.IndexOf(endMarker, start, StringComparison.Ordinal);
            if (end >= 0) text = text.Remove(start, end + endMarker.Length - start).TrimEnd();
        }
        var managed = $"""

            {startMarker}
            listen_addresses = '127.0.0.1'
            port = {_config.DatabasePort}
            max_connections = 20
            shared_buffers = '128MB'
            {endMarker}
            """;
        File.WriteAllText(configPath, text + managed + Environment.NewLine, new UTF8Encoding(false));
    }

    private async Task WaitForDatabaseAsync(CancellationToken cancellationToken)
    {
        _log.Status("Waiting for PostgreSQL...");
        var deadline = DateTime.UtcNow + DatabaseTimeout;
        while (DateTime.UtcNow < deadline)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var result = await ProcessRunner.RunAsync(
                _paths.PgIsReady,
                new[] { "-h", "127.0.0.1", "-p", _config.DatabasePort.ToString(), "-U", "dmforge", "-d", "postgres" },
                _paths.ProgramRoot,
                null,
                TimeSpan.FromSeconds(5),
                _log,
                false);
            if (result.ExitCode == 0) return;
            await Task.Delay(500, cancellationToken);
        }
        throw new TimeoutException("PostgreSQL did not become ready within 60 seconds.");
    }

    private async Task ApplyMigrationsAsync()
    {
        _log.Status("Applying database migrations...");
        var result = await ProcessRunner.RunAsync(
            _paths.Node,
            new[]
            {
                _paths.PrismaCli,
                "migrate", "deploy",
                "--config", _paths.PrismaConfig,
                "--schema", _paths.PrismaSchema
            },
            _paths.ProgramRoot,
            CommonEnvironment(),
            MigrationTimeout,
            _log);
        EnsureSuccess(result, "Prisma migrations failed; DM Forge was not started");
    }

    private async Task BootstrapSrdAsync()
    {
        _log.Status("Initializing redistributable SRD content...");
        var result = await ProcessRunner.RunAsync(
            _paths.Node,
            new[] { _paths.BootstrapSrd },
            _paths.AppRoot,
            CommonEnvironment(),
            TimeSpan.FromMinutes(3),
            _log);
        EnsureSuccess(result, "SRD bootstrap failed; DM Forge was not started");
    }

    private void StartServer()
    {
        _log.Status("Starting DM Forge...");
        _shutdownToken = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(24));
        var start = new ProcessStartInfo
        {
            FileName = _paths.Node,
            WorkingDirectory = _paths.AppRoot,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        start.ArgumentList.Add(_paths.Server);
        foreach (var item in CommonEnvironment()) start.Environment[item.Key] = item.Value;
        start.Environment["NODE_ENV"] = "production";
        start.Environment["HOSTNAME"] = "127.0.0.1";
        start.Environment["PORT"] = _config.ApplicationPort.ToString();
        start.Environment["DMFORGE_SHUTDOWN_TOKEN"] = _shutdownToken;

        _server = new Process { StartInfo = start, EnableRaisingEvents = true };
        _server.OutputDataReceived += (_, eventArgs) => AppendServerLog(eventArgs.Data);
        _server.ErrorDataReceived += (_, eventArgs) => AppendServerLog(eventArgs.Data);
        if (!_server.Start()) throw new InvalidOperationException("Could not start the bundled Node runtime.");
        _server.BeginOutputReadLine();
        _server.BeginErrorReadLine();
        _log.Info($"Started Next.js process PID {_server.Id} on 127.0.0.1:{_config.ApplicationPort}.");
    }

    private async Task WaitForHealthAsync(CancellationToken cancellationToken)
    {
        _log.Status("Waiting for application health checks...");
        var deadline = DateTime.UtcNow + ServerTimeout;
        while (DateTime.UtcNow < deadline)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (_server?.HasExited == true)
            {
                throw new InvalidOperationException("DM Forge exited during startup. See server.log.");
            }
            try
            {
                using var response = await _http.GetAsync(AppUrl + "/api/health", cancellationToken);
                if (response.StatusCode == HttpStatusCode.OK)
                {
                    var health = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken);
                    if (health.TryGetProperty("status", out var status) && status.GetString() == "ok") return;
                }
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested) { }
            await Task.Delay(500, cancellationToken);
        }
        throw new TimeoutException("DM Forge did not pass health checks within 90 seconds.");
    }

    private bool DatabaseStatusSaysRunning()
    {
        if (!File.Exists(Path.Combine(_paths.Database, "PG_VERSION"))) return false;
        try
        {
            var result = ProcessRunner.RunAsync(
                _paths.PgCtl,
                new[] { "status", "-D", _paths.Database },
                _paths.ProgramRoot,
                null,
                TimeSpan.FromSeconds(10),
                _log,
                false).GetAwaiter().GetResult();
            return result.ExitCode == 0;
        }
        catch { return false; }
    }

    private Task<bool> IsDatabaseRunningAsync() => Task.FromResult(DatabaseStatusSaysRunning());

    private void AppendServerLog(string? line)
    {
        if (string.IsNullOrEmpty(line)) return;
        lock (_serverLogGate)
        {
            File.AppendAllText(_paths.ServerLog, $"{DateTimeOffset.Now:O} {line}{Environment.NewLine}");
        }
    }

    private void ReportIdleWorkingSet()
    {
        try
        {
            var processes = new List<Process> { Process.GetCurrentProcess() };
            if (_server is not null && !_server.HasExited) processes.Add(_server);
            var postmasterPid = File.ReadLines(Path.Combine(_paths.Database, "postmaster.pid")).FirstOrDefault();
            if (int.TryParse(postmasterPid, out var postgresPid))
            {
                processes.Add(Process.GetProcessById(postgresPid));
            }
            var bytes = processes.Sum(process =>
            {
                process.Refresh();
                return process.WorkingSet64;
            });
            _log.Status($"Approximate idle RAM (launcher + Node + PostgreSQL): {bytes / 1024d / 1024d:0.0} MiB");
            foreach (var process in processes)
            {
                if (!ReferenceEquals(process, _server)) process.Dispose();
            }
        }
        catch (Exception error)
        {
            _log.Info("Idle RAM measurement was unavailable: " + error.Message);
        }
    }

    private static void EnsureSuccess(ProcessResult result, string message)
    {
        if (result.ExitCode != 0) throw new InvalidOperationException($"{message} (exit code {result.ExitCode}).");
    }

    public async ValueTask DisposeAsync()
    {
        if (_server is not null && !_server.HasExited)
        {
            _log.Status("Stopping DM Forge server...");
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, AppUrl + "/api/runtime/shutdown");
                request.Headers.Add("X-DMForge-Shutdown-Token", _shutdownToken);
                using var response = await _http.SendAsync(request);
            }
            catch { }
            try
            {
                using var wait = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                await _server.WaitForExitAsync(wait.Token);
            }
            catch
            {
                _log.Info("The server did not stop in time; terminating its process tree.");
                try { _server.Kill(true); } catch { }
            }
        }
        _server?.Dispose();

        if (_postgresStarted && DatabaseStatusSaysRunning())
        {
            _log.Status("Stopping private PostgreSQL...");
            try
            {
                var result = await ProcessRunner.RunAsync(
                    _paths.PgCtl,
                    new[] { "stop", "-D", _paths.Database, "-m", "fast", "-w", "-t", "30" },
                    _paths.ProgramRoot,
                    null,
                    TimeSpan.FromSeconds(35),
                    _log);
                if (result.ExitCode != 0) _log.Error("PostgreSQL reported an error during clean shutdown.");
            }
            catch (Exception error)
            {
                _log.Error("PostgreSQL shutdown failed: " + error.Message);
            }
        }
        _http.Dispose();
    }

    private static int FindAvailablePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static bool IsPortAvailable(int port)
    {
        if (port is < 1024 or > 65535) return false;
        try
        {
            using var listener = new TcpListener(IPAddress.Loopback, port);
            listener.Start();
            return true;
        }
        catch (SocketException) { return false; }
    }

    public static void OpenBrowser(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch { }
    }
}
