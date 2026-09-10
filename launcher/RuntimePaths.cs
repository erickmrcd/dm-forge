namespace DMForge.Launcher;

internal sealed class RuntimePaths
{
    public required string ProgramRoot { get; init; }
    public required string AppRoot { get; init; }
    public required string RuntimeRoot { get; init; }
    public required string AppData { get; init; }
    public required string Database { get; init; }
    public required string PrivateStorage { get; init; }
    public required string Logs { get; init; }
    public required string Backups { get; init; }
    public required string UserRuntime { get; init; }
    public required string ConfigDirectory { get; init; }
    public required string ConfigFile { get; init; }
    public required string Node { get; init; }
    public required string InitDb { get; init; }
    public required string PgCtl { get; init; }
    public required string PgIsReady { get; init; }
    public required string CreateDb { get; init; }
    public required string Psql { get; init; }
    public required string PdfWorker { get; init; }
    public required string Tesseract { get; init; }
    public required string Tessdata { get; init; }
    public required string Server { get; init; }
    public required string BootstrapSrd { get; init; }
    public required string PrismaCli { get; init; }
    public required string PrismaConfig { get; init; }
    public required string PrismaSchema { get; init; }
    public required string VersionFile { get; init; }

    public string LauncherLog => Path.Combine(Logs, "launcher.log");
    public string ServerLog => Path.Combine(Logs, "server.log");
    public string PostgresLog => Path.Combine(Logs, "postgres.log");
    public string PdfWorkerLog => Path.Combine(Logs, "pdf-worker.log");
    public string PidFile => Path.Combine(UserRuntime, "launcher.pid");

    public static RuntimePaths Resolve(string? dataRootOverride)
    {
        var programRoot = Path.GetFullPath(AppContext.BaseDirectory);
        var portable = Environment.GetEnvironmentVariable("DMFORGE_PORTABLE") == "1";
        var defaultData = portable
            ? Path.Combine(programRoot, "user-data")
            : Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DMForge");
        var appData = Path.GetFullPath(dataRootOverride ?? defaultData);
        var appRoot = Path.Combine(programRoot, "app");
        var runtimeRoot = Path.Combine(programRoot, "runtime");
        var logs = Path.Combine(appData, "logs");

        return new RuntimePaths
        {
            ProgramRoot = programRoot,
            AppRoot = appRoot,
            RuntimeRoot = runtimeRoot,
            AppData = appData,
            Database = Path.Combine(appData, "data", "postgres"),
            PrivateStorage = Path.Combine(appData, "storage", "private"),
            Logs = logs,
            Backups = Path.Combine(appData, "backups"),
            UserRuntime = Path.Combine(appData, "runtime"),
            ConfigDirectory = Path.Combine(appData, "config"),
            ConfigFile = Path.Combine(appData, "config", "dmforge.json"),
            Node = Path.Combine(runtimeRoot, "node", "node.exe"),
            InitDb = Path.Combine(runtimeRoot, "postgres", "bin", "initdb.exe"),
            PgCtl = Path.Combine(runtimeRoot, "postgres", "bin", "pg_ctl.exe"),
            PgIsReady = Path.Combine(runtimeRoot, "postgres", "bin", "pg_isready.exe"),
            CreateDb = Path.Combine(runtimeRoot, "postgres", "bin", "createdb.exe"),
            Psql = Path.Combine(runtimeRoot, "postgres", "bin", "psql.exe"),
            PdfWorker = Path.Combine(runtimeRoot, "pdf-worker", "dmforge-pdf-worker.exe"),
            Tesseract = Path.Combine(runtimeRoot, "tesseract", "tesseract.exe"),
            Tessdata = Path.Combine(runtimeRoot, "tesseract", "tessdata"),
            Server = Path.Combine(appRoot, "server.js"),
            BootstrapSrd = Path.Combine(appRoot, "bootstrap-srd.mjs"),
            PrismaCli = Path.Combine(programRoot, "prisma-cli", "node_modules", "prisma", "build", "index.js"),
            PrismaConfig = Path.Combine(programRoot, "prisma", "prisma.config.ts"),
            PrismaSchema = Path.Combine(programRoot, "prisma", "schema.prisma"),
            VersionFile = Path.Combine(programRoot, "VERSION")
        };
    }

    public void EnsureUserDirectories()
    {
        foreach (var directory in new[]
        {
            Database,
            Path.Combine(PrivateStorage, "documents"),
            Path.Combine(PrivateStorage, "documents", "tmp"),
            Path.Combine(PrivateStorage, "imports"),
            Path.Combine(PrivateStorage, "pages"),
            Logs,
            Backups,
            UserRuntime,
            ConfigDirectory
        })
        {
            Directory.CreateDirectory(directory);
        }
    }
}
