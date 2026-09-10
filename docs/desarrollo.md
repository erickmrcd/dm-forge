# Guía de desarrollo

Para maintainer/developer. El usuario de un portable debe seguir [uso](uso.md). Se conserva esta guía canónica sin duplicarla en `development.md`.

## Requisitos: development vs distribution

| Componente | Desarrollo                      | Empaquetado Windows x64                               |
| ---------- | ------------------------------- | ----------------------------------------------------- |
| Node       | >=22.12; validado con 24.20.0   | 24.20.0 incluido                                      |
| pnpm       | 10.34.5                         | No necesario                                          |
| PostgreSQL | 17 local o Docker Compose       | 17.11-1 privado incluido                              |
| Python     | >=3.11, preferiblemente venv    | Worker PyInstaller incluido                           |
| Tesseract  | 5 y eng/spa/osd                 | 5.4.0.20240606 y tres idiomas incluidos               |
| Docker     | Sólo para PostgreSQL de Compose | No necesario                                          |
| .NET       | No necesario para web           | Launcher autocontenido; construirlo exige SDK 8.0.302 |
| Storage    | storage/private bajo checkout   | LocalAppData/DMForge/storage/private                  |

Las versiones exactas para **construir** el portable están en [distribución](distribution.md). El build exige Python 3.11.9; el desarrollo general acepta >=3.11.

## Quick start desde clon limpio

Copia la URL Git real que facilite el propietario. Este bloque pide la URL, sin inventar un remoto público, y crea `dm-forge` en la carpeta actual. Omítelo si ya tienes checkout:

```powershell
$dmForgeRemote = Read-Host 'URL Git de DM Forge'
git clone $dmForgeRemote dm-forge
Set-Location dm-forge
```

Todos los comandos siguientes parten de la raíz que contiene package.json. Comprueba `node --version`, `pnpm --version`, `python --version` y `tesseract --version`. Si Corepack está instalado, `corepack enable` y `corepack prepare pnpm@10.34.5 --activate` activan pnpm. Si PowerShell bloquea pnpm.ps1 usa `pnpm.cmd`, sin cambiar la política global.

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
pnpm install --frozen-lockfile
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools\pdf_import\requirements.txt
```

Configura en `.env` `PDF_WORKER_PYTHON=".venv/Scripts/python.exe"`. Para que pdf:check/pdf:test usen el mismo Python, activa el venv o antepón su carpeta al PATH de esta terminal:

```powershell
$env:PATH = (Join-Path (Get-Location) '.venv\Scripts') + ';' + $env:PATH
python --version
tesseract --list-langs
docker compose up -d postgres
docker compose ps
pnpm db:migrate
pnpm db:generate
pnpm pdf:check
pnpm dev
```

Docker Desktop/Engine debe estar iniciado; espera PostgreSQL healthy. Si utilizas PostgreSQL local 17 omite Compose y configura DATABASE_URL. Next anuncia normalmente http://localhost:3000. Los idiomas OCR deben incluir eng, spa y osd. `pdf:check` no carga `.env`: para rutas OCR/storage alternativas utiliza variables de la terminal, como explica [PDF](pdf-import.md).

Opcionalmente, `pnpm db:seed` recrea la muestra ficticia Boareskyr Chronicles/DM Forge sample; `pnpm srd:import` importa cuatro JSON SRD mediante upsert. Son independientes y no son backups.

En macOS/Linux el venv usa `.venv/bin/python`, activable con `source .venv/bin/activate`; los comandos pnpm son iguales. La validación de esta revisión se hace en Windows y no certifica otros sistemas.

## Qué arranca cada comando

```text
docker compose up -d postgres → PostgreSQL externo a Next
pnpm dev → Next App Router: UI, Server Actions y Route Handlers
  upload → archivo privado completo + SourceDocument + ImportJob en DB
  → Node detached con tsx (scripts/process-pdf-job.ts), bajo demanda
  → cola local limitada → Python process.py → Tesseract si hace falta OCR
  → JSON privado → candidatos → Review → importación transaccional
```

`pnpm dev` no arranca PostgreSQL ni un servicio Python persistente. En portable la cola corre dentro del servidor y ejecuta el worker incluido. Ambos modos mantienen estado en PostgreSQL. Véanse [arquitectura](architecture.md) y [PDF](pdf-import.md).

Para detener Next pulsa Ctrl+C; un runner PDF detached puede continuar: cancela/espera desde la UI antes de parar DB. `docker compose stop` conserva datos. `docker compose down` conserva volumen sin `-v`. No detengas servicios ajenos.

## Variables de entorno

`.env.example` es una plantilla sin secretos reales. Next y scripts TS con dotenv cargan `.env`; pdf:check/pdf:test ejecutan Python directamente y no lo cargan. Los paths se implementan en `src/lib/app-paths.ts`; el launcher pasa su propia configuración al servidor.

| Variable                                       | Required       | Development default              | Packaged behavior                             | Description                                       |
| ---------------------------------------------- | -------------- | -------------------------------- | --------------------------------------------- | ------------------------------------------------- |
| DATABASE_URL                                   | Sí, aplicación | Plantilla localhost:5432/dmforge | Generada para DB privada                      | Conexión Prisma; no compartir valor real          |
| PRIVATE_STORAGE_PATH                           | No             | storage/private                  | Launcher fija data root/storage/private       | PDF y JSON privados                               |
| MAX_PDF_UPLOAD_MB                              | No             | 500                              | Mismo default, heredable                      | Límite de bytes recibidos por streaming           |
| PDF_WORKER_PYTHON                              | No             | python                           | Ignorada para worker                          | Python de desarrollo                              |
| PDF_PAGE_TIMEOUT_SECONDS                       | No             | 60                               | Mismo default                                 | Timeout por intento OCR, mínimo 5                 |
| PDF_JOB_TIMEOUT_MINUTES                        | No             | 120                              | Mismo default                                 | Timeout global y referencia de lock               |
| PDF_IMPORT_MAX_CONCURRENCY                     | No             | 1                                | Mismo default                                 | Trabajos pesados simultáneos                      |
| PDF_IMPORT_PERSIST_TIMEOUT_SECONDS             | No             | 120                              | Mismo default                                 | Timeout al guardar candidatos detectados          |
| PDF_IMPORT_STALE_MINUTES                       | No             | 5                                | Mismo default                                 | Heartbeat vencido antes de reconciliar            |
| PDF_IMPORT_DEBUG                               | No             | false                            | Heredable                                     | Artifacts privados; no exclusivo de dev           |
| DMFORGE_TESSERACT_EXE                          | No en dev      | Tesseract en PATH                | Launcher fija runtime/tesseract/tesseract.exe | Override real; TESSERACT_PATH no existe           |
| TESSDATA_PREFIX                                | No en dev      | Resolución de Tesseract          | Launcher fija tessdata                        | Carpeta con eng/spa/osd.traineddata               |
| DMFORGE_PACKAGED                               | Interna        | Ausente                          | 1                                             | Selección de modo; no activar para dev            |
| DMFORGE_PORTABLE                               | No             | No cambia default de dev         | 1: user-data junto al EXE                     | Mantener consistente entre arranques              |
| DMFORGE_APP_ROOT                               | Interna        | cwd                              | app del artifact                              | Raíz de aplicación                                |
| DMFORGE_APP_DATA                               | Interna        | app root                         | Launcher pasa su data root                    | Para cambiar raíz del launcher se usa --data-root |
| DMFORGE_RUNTIME                                | Interna        | app root/runtime                 | runtime del artifact                          | Binarios privados                                 |
| DMFORGE_PDF_WORKER_EXE                         | Interna        | Derivada de runtime, no usada    | Launcher la fija                              | Worker empaquetado                                |
| DMFORGE_SRD_DATA_PATH                          | No             | app root/data/srd-5.1            | app/data/srd-5.1                              | JSON del bootstrap                                |
| DMFORGE_SHUTDOWN_TOKEN                         | Interna        | Ausente                          | Aleatorio en memoria                          | Apagado local; nunca copiar                       |
| HOSTNAME, PORT                                 | Framework      | CLI de Next dev                  | 127.0.0.1 y puerto disponible guardado        | Bind standalone                                   |
| NODE_ENV                                       | Framework      | development por Next             | production                                    | Modo web/Prisma                                   |
| LOCALAPPDATA                                   | Sistema        | No cambia storage dev            | Base del data root normal                     | No redefinir para configurar desarrollo           |
| DMFORGE_TESSERACT_SOURCE                       | Sólo build     | Sin definir                      | No usada en equipo final                      | Carpeta de Tesseract a copiar                     |
| DMFORGE_VERSION                                | Sólo build     | Sin definir                      | Build asigna package.json                     | No sustituye versión de UI                        |
| NEXT_TELEMETRY_DISABLED                        | No             | Framework                        | 1 en build/launcher                           | Telemetría Next                                   |
| PRISMA_HIDE_UPDATE_MESSAGE, CHECKPOINT_DISABLE | Internas       | Sin definir                      | 1 por launcher                                | Avisos/checks de actualización CLI                |

No copies variables internas ni secretos de launcher a `.env` para simular un portable. La fuente de versión es package.json.

## Todos los scripts de package.json

| Categoría                  | Comando/script                     | Implementación y efecto                                               |
| -------------------------- | ---------------------------------- | --------------------------------------------------------------------- |
| Development                | pnpm dev                           | next dev                                                              |
| Development                | pnpm build                         | next build; .next/standalone, no EXE                                  |
| Testing                    | pnpm lint                          | eslint . --max-warnings=0                                             |
| Testing                    | pnpm test                          | vitest run; unitarias e integración                                   |
| Maintenance                | pnpm format                        | prettier --write .; modifica archivos, revisar alcance                |
| Maintenance                | pnpm format:check                  | prettier --check .; sólo inspección                                   |
| Database                   | pnpm db:generate                   | prisma generate                                                       |
| Database                   | pnpm db:migrate                    | prisma migrate dev; sólo desarrollo                                   |
| Database                   | pnpm db:seed                       | prisma db seed; muestra ficticia                                      |
| Database                   | pnpm db:studio                     | prisma studio; inspector editable                                     |
| Database                   | pnpm db:reset                      | prisma migrate reset; **destructivo**, véase [DB](database.md)        |
| Import                     | pnpm srd:import                    | tsx scripts/import-srd.ts                                             |
| PDF / OCR / diagnostics    | pnpm pdf:check                     | python tools/pdf_import/process.py --check                            |
| PDF / OCR / testing        | pnpm pdf:test                      | python -m unittest discover -s tools/pdf_import/tests -p test_*.py -v |
| Distribution               | pnpm dist:windows                  | scripts/dist-windows.ps1; recrea artifact                             |
| Distribution / diagnostics | pnpm dist:check                    | scripts/dist-check.ps1                                                |
| Distribution / diagnostics | pnpm runtime:check                 | scripts/runtime-check.ps1                                             |
| Distribution / testing     | pnpm dist:smoke                    | scripts/dist-smoke.ps1; pruebas y reporte                             |
| Database / lifecycle       | postinstall (pnpm run postinstall) | prisma generate; automático tras install                              |

Los cuatro scripts PowerShell usan `powershell -NoProfile -ExecutionPolicy Bypass -File`. No hay pnpm start/release/migrate ni pnpm-workspace.yaml. El CLI Prisma de packaging se instala separadamente. Esta tarea no añade scripts.

## Trabajar en un cambio

UI: src/app y src/components. Dominio: src/features y src/domain. Paths/Prisma: src/lib. Persistencia: prisma. PDF: tools/pdf_import. Shell Windows: launcher. Packaging: scripts.

Para schema sigue [DB](database.md); para regresión [testing](testing.md); para pendientes [mantenimiento](maintenance.md); para ramas/staging/commit/merge [Git](git-workflow.md). La evidencia de esta revisión queda en [verificación documental](documentation-validation.md). Comandos de reset, creación de migraciones, empaquetado y publicación se contrastan con código/ayuda sin ejecutarlos sobre datos reales ni producir release.
