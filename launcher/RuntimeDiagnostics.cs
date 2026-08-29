namespace DMForge.Launcher;

internal static class RuntimeDiagnostics
{
    public static async Task RunAsync(RuntimePaths paths, LauncherLog log)
    {
        var checks = new[]
        {
            ("Node", paths.Node, new[] { "--version" }),
            ("PostgreSQL", Path.Combine(paths.RuntimeRoot, "postgres", "bin", "postgres.exe"), new[] { "--version" }),
            ("PDF worker", paths.PdfWorker, new[] { "--check" }),
            ("Tesseract", paths.Tesseract, new[] { "--version" }),
            ("Tesseract languages", paths.Tesseract, new[] { "--list-langs" })
        };

        foreach (var (name, executable, arguments) in checks)
        {
            if (!File.Exists(executable)) throw new FileNotFoundException($"{name} is missing.", executable);
            var environment = name.StartsWith("Tesseract", StringComparison.Ordinal) || name == "PDF worker"
                ? new Dictionary<string, string?>
                {
                    ["TESSDATA_PREFIX"] = paths.Tessdata,
                    ["DMFORGE_TESSERACT_EXE"] = paths.Tesseract,
                    ["PRIVATE_STORAGE_PATH"] = paths.PrivateStorage
                }
                : null;
            var result = await ProcessRunner.RunAsync(
                executable,
                arguments,
                paths.ProgramRoot,
                environment,
                TimeSpan.FromSeconds(30),
                log);
            if (result.ExitCode != 0) throw new InvalidOperationException($"{name} check failed.");
            log.Status($"{name}: ok");
        }

        var languageResult = await ProcessRunner.RunAsync(
            paths.Tesseract,
            new[] { "--list-langs" },
            paths.ProgramRoot,
            new Dictionary<string, string?> { ["TESSDATA_PREFIX"] = paths.Tessdata },
            TimeSpan.FromSeconds(30),
            log,
            false);
        foreach (var language in new[] { "eng", "spa", "osd" })
        {
            if (!languageResult.StandardOutput.Split('\n').Any(line => line.Trim() == language))
            {
                throw new InvalidOperationException($"Bundled Tesseract language {language} is missing.");
            }
        }
        log.Status("Packaged runtime diagnostics passed.");
    }
}
