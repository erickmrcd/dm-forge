# Windows x64 standalone distribution

DM Forge v0.3.0 packages the existing local web application as an offline-capable Windows x64 folder. It is not an installer and does not register services, write to `Program Files`, change `PATH`, add antivirus exclusions, or require administrator rights.

## Runtime architecture

The native launcher is a self-contained .NET 8 console executable. .NET was selected because it provides a small single-file Windows process owner with native mutex, process, socket, HTTP, cryptography, and browser-launch APIs without introducing Electron or requiring a target-machine runtime.

```text
DMForge.exe
  -> runtime/postgres (private cluster, loopback only)
  -> runtime/node/node.exe app/server.js (Next production standalone)
  -> runtime/pdf-worker/dmforge-pdf-worker.exe (spawned per import job)
       -> runtime/tesseract/tesseract.exe + private tessdata
  -> default browser after /api/health reports ready
```

The launcher owns PostgreSQL and Node. The PDF worker is intentionally not a daemon: the existing database-backed queue invokes a packaged worker process for each job and retains the same JSON/artifact contract used in development.

## Build

Run from a Windows x64 development checkout:

```powershell
pnpm install --frozen-lockfile
pnpm dist:windows
```

Pinned build inputs are recorded in `package.json`, `pnpm-lock.yaml`, `global.json`, `tools/pdf_import/requirements-build.txt`, `packaging/prisma-cli/pnpm-lock.yaml`, and `packaging/runtime-versions.json`. The current build requires:

- Node.js 24.20.0 and pnpm 10.34.5;
- Python 3.11.9;
- .NET SDK 8.0.302 (the launcher contains .NET runtime 8.0.6);
- the pinned UB Mannheim Tesseract 5.4.0.20240606 build, either discoverable as `tesseract.exe` or provided with `DMFORGE_TESSERACT_SOURCE`;
- network access when a verified runtime archive or license is not already in `.runtime-cache`.

Node.js, PostgreSQL, Prisma's Windows schema engine, and language-data downloads are acquired only while building and are checked against committed SHA-256 values. Tesseract executable acquisition is deliberately a documented build input because running its installer silently would mutate the build machine; no installer or download runs on an end-user machine. A mismatched Python, .NET, Tesseract, engine, or archive version fails the build.

`pnpm dist:windows` performs these steps from scratch:

1. removes the previous artifact;
2. builds Next.js with `output: "standalone"` and materializes pnpm's traced junction dependencies;
3. bundles the idempotent SRD import entry point;
4. installs a production-only pinned Prisma migration CLI;
5. stages verified Node.js and PostgreSQL runtimes;
6. builds the Python worker as one PyInstaller executable without runtime `pip install`;
7. stages Tesseract and verified `eng`, `spa`, and `osd` data;
8. publishes the self-contained launcher using the version from `package.json`;
9. copies official license files and notices;
10. removes environment files and source maps, emits a size report, and runs the distribution check.

The output is:

```text
dist/dm-forge-win-x64/
|-- DMForge.exe
|-- VERSION
|-- SIZE_REPORT.txt
|-- app/                  Next.js standalone + SRD bootstrap
|-- prisma/               schema, production config, migrations
|-- prisma-cli/           production migration CLI only
|-- runtime/
|   |-- node/node.exe
|   |-- postgres/{bin,lib,share}/
|   |-- pdf-worker/dmforge-pdf-worker.exe
|   `-- tesseract/{tesseract.exe,tessdata/}
`-- licenses/             runtime and dependency license texts
```

The final folder contains no `.env`, Git metadata, private storage, PDFs, development database, credentials, test fixtures, or source maps.

## Program and user paths

Program files are resolved relative to `DMForge.exe`. Mutable data defaults to `%LOCALAPPDATA%\DMForge`:

```text
%LOCALAPPDATA%\DMForge\
|-- data/postgres/              private PostgreSQL cluster
|-- storage/private/
|   |-- documents/              managed user PDFs
|   |   `-- tmp/                in-progress `.part` uploads only
|   |-- imports/                job JSON and extraction artifacts
|   `-- pages/                  private page artifacts
|-- logs/
|   |-- launcher.log
|   |-- server.log
|   |-- postgres.log
|   `-- pdf-worker.log
|-- backups/                    reserved for v0.3.3
|-- runtime/                    PID and temporary runtime state
`-- config/dmforge.json         ports, random DB password, initialized marker
```

Logs rotate to one `.1` file after reaching 5 MiB. Launcher logs redact PostgreSQL URLs and never intentionally record passwords or extracted document text. Private files never live in the program folder, so replacing build A with build B preserves the database and documents. `DMFORGE_PORTABLE=1` is an opt-in foundation that moves data to `user-data` next to the executable; Local AppData remains the default.

Development mode remains explicit and unchanged: it uses repository storage, the Python source worker, system Tesseract, and the configured development PostgreSQL. Packaged mode is selected only with `DMFORGE_PACKAGED=1`, which the launcher sets itself.

Large uploads use the same Node Route Handler in development and in the standalone server. The request body streams directly to the private AppData tree selected by `AppPaths`; it never uses `process.cwd()` as packaged document storage. `MAX_PDF_UPLOAD_MB` is configurable in the launcher environment and defaults to 500 MB. Uploads are bounded by their actual received byte count, and partial files are deleted on validation failure, storage failure, oversize, or client abort. No middleware or proxy buffers this endpoint.

## First and later starts

On first start the launcher:

1. creates the user directories and random 192-bit database password;
2. selects available loopback database and application ports and saves them;
3. runs bundled `initdb` only when `PG_VERSION` is absent;
4. writes managed PostgreSQL settings for `127.0.0.1`, SCRAM authentication, and the saved port;
5. starts the private cluster and creates the `dmforge` database if it is missing;
6. runs bundled Prisma `migrate deploy`;
7. runs the idempotent redistributable SRD bootstrap (never the fictional development seed);
8. starts bundled Node.js and the Next.js production server on `127.0.0.1`;
9. waits up to 90 seconds for `/api/health`;
10. opens the default browser only after health succeeds.

On later starts it reuses the cluster, password, and ports when available, checks that the database exists, applies only pending migrations, re-runs the idempotent SRD upserts, and starts the server. A first run interrupted after `initdb` can therefore resume without reinitializing the cluster.

The database is never installed as a Windows service and never binds to `0.0.0.0`. `DATABASE_URL` exists only in child-process memory and is constructed from private configuration; no packaged `.env` is written. A port is changed only when its saved value is invalid or occupied by another process.

## Instance ownership and shutdown

A per-user named mutex allows one launcher instance. A second launch reads the saved port, waits for the existing `/api/health` to become ready, and then opens that healthy instance. It does not start another database or server.

Closing the browser does not stop DM Forge. The launcher console remains the runtime owner: press `O` to reopen the application or `Q`/Ctrl+C to stop it. Shutdown calls a random-token-protected loopback route, disconnects Prisma, waits for Node, then uses bundled `pg_ctl stop -m fast`. Process-tree termination is a last resort only after the Node timeout. The launcher monitors both Node and the private PostgreSQL cluster and reports an unexpected exit rather than pretending the application is healthy.

PostgreSQL's normal WAL recovery handles an abrupt machine or launcher termination on the next start. This is not a guarantee against physical database corruption and does not replace the backup/upgrade work planned for v0.3.3.

## Health and diagnostics

`GET /api/health` returns no secrets and checks:

- application route execution;
- a live database query;
- readable/writable private storage;
- packaged PDF-worker executable presence;
- packaged Tesseract executable and `eng`, `spa`, and `osd` data.

Available validation commands are:

```powershell
pnpm dist:check
pnpm runtime:check
pnpm dist:smoke
```

`dist:check` validates structure, forbidden content, development-package absence, the pinned Prisma schema engine, Node, PostgreSQL, worker, Tesseract, languages, and licenses. `dist:smoke` blocks Prisma's engine mirror, uses an isolated data root, performs first and second launcher starts, requests home and health, checks port and cluster reuse, confirms the engine was not downloaded or mutated, preserves a private-storage marker, records approximate startup/RAM figures, and processes fictional native and scanned PDFs with the packaged worker and bundled OCR.

Before release, the packaged-runtime smoke also includes a raw large-PDF upload against its saved `127.0.0.1:<dynamic-port>`, followed by `/api/health` and job inspection. The fixture must be generated locally and remain outside the distribution. A private real-world manual may be used for local sign-off, but its bytes, extracted text, and snapshots must never enter the repository or diagnostic report.

## Offline clean-machine test

The final external release gate is a Windows Sandbox or equivalent clean Windows x64 VM test. A reproducible Sandbox procedure is:

1. Build and run all checks on the development machine.
2. Create a `.wsb` file with networking disabled and a read-only mapping to the artifact:

   ```xml
   <Configuration>
     <Networking>Disable</Networking>
     <MappedFolders>
       <MappedFolder>
         <HostFolder>C:\path\to\dist\dm-forge-win-x64</HostFolder>
         <SandboxFolder>C:\DMForgeSource</SandboxFolder>
         <ReadOnly>true</ReadOnly>
       </MappedFolder>
     </MappedFolders>
   </Configuration>
   ```

3. In Sandbox, copy `C:\DMForgeSource` to `C:\DMForge`, disconnect any remaining network path, and run `C:\DMForge\DMForge.exe` as the normal Sandbox user.
4. Confirm the browser opens only after ready; create a campaign; inspect the SRD Compendium; import one fictional/native and one scanned PDF; close with `Q`.
5. Run it again and confirm the campaign, imported content, ports, and documents remain.
6. Replace only `C:\DMForge` with another build and confirm `%LOCALAPPDATA%\DMForge` still loads.
7. Confirm Task Manager shows no DM Forge Node/PostgreSQL processes after clean shutdown.

This repository can build and exercise the packaged components on the development host, but it cannot itself prove the absence of preinstalled dependencies on another OS image. Record the external Sandbox result before declaring v0.3.0 released.

## Licensing and current limitations

The distribution copies official license texts under `licenses/`; the component inventory is in `THIRD_PARTY_NOTICES.md`. PyMuPDF is offered under AGPL-3.0 or an Artifex commercial license. Distribution must not proceed until the project owner confirms that DM Forge's intended distribution terms comply with one of those options.

`DMForge.exe` and the PyInstaller worker are currently unsigned, so Windows Defender or SmartScreen may require a normal user confirmation or may produce a false positive. DM Forge never attempts to bypass or modify antivirus protection. v0.3.0 has a console launcher rather than a polished tray UI and intentionally has no installer, updater, telemetry, or backup/restore UI.
