# Distribución manual para Windows x64

DM Forge 0.3.0 conserva la aplicación web local y la empaqueta como una carpeta portable, capaz de funcionar sin Internet. No es un instalador: no registra servicios, no escribe en `Program Files`, no cambia `PATH`, no crea exclusiones antivirus y no necesita privilegios de administrador en el equipo final.

Estado documental v0.3.6: package.json conserva 0.3.0, no publicada según el changelog. `dist/` puede contener artifacts locales ignorados; su presencia no acredita una release. Esta tarea no construye EXE, installer ni release. El próximo empaquetado formal se reserva para v0.4.0.

## Arquitectura del artefacto

```text
DMForge.exe                         lanzador .NET 8 autocontenido
  -> runtime/postgres              clúster privado, sólo loopback
  -> runtime/node/node.exe         app/server.js de Next.js
  -> runtime/pdf-worker/*.exe      proceso por trabajo PDF
       -> runtime/tesseract        OCR y datos privados
  -> navegador predeterminado      sólo tras /api/health sano
```

El equipo final no necesita Docker, Node.js, pnpm, Python, PostgreSQL, Tesseract, Git, .NET, permisos de administrador ni red. El servidor y PostgreSQL enlazan `127.0.0.1`; no hay acceso remoto soportado.

## Herramientas de construcción

El build es reproducible sólo con las versiones fijadas por el repositorio:

| Herramienta/componente | Versión            | Fuente de verdad                          |
| ---------------------- | ------------------ | ----------------------------------------- |
| Windows                | x64                | scripts y proyectos de launcher           |
| PowerShell             | 5.1 o posterior    | scripts `.ps1`                            |
| Node.js                | 24.20.0            | `packaging/runtime-versions.json`         |
| pnpm                   | 10.34.5            | `package.json`                            |
| Python                 | 3.11.9             | `packaging/runtime-versions.json`         |
| .NET SDK               | 8.0.302 exacto     | `global.json`                             |
| runtime .NET incluido  | 8.0.6              | `packaging/runtime-versions.json`         |
| Tesseract UB Mannheim  | 5.4.0.20240606 x64 | `packaging/runtime-versions.json`         |
| PostgreSQL incluido    | 17.11-1 x64        | descargado y verificado por el script     |
| PyInstaller            | 6.22.2             | `tools/pdf_import/requirements-build.txt` |

También deben estar disponibles `curl.exe` y `tar.exe`, incluidos en Windows moderno, y acceso a Internet cuando `.runtime-cache/` no contenga ya los archivos verificados. El script descarga Node, PostgreSQL, datos `eng`/`spa`/`osd`, engine Prisma y licencias. Comprueba SHA-256 de archivos procesados por Get-VerifiedDownload y del engine; las licencias descargadas no pasan por esa verificación. No descarga ni instala nada en el equipo final.

Tesseract es una entrada explícita: instala o extrae la versión fijada y deja `tesseract.exe` en `PATH`, o indica su carpeta antes del build:

```powershell
$env:DMFORGE_TESSERACT_SOURCE = 'C:\Program Files\Tesseract-OCR'
```

El script no ejecuta silenciosamente el instalador de Tesseract. Una versión diferente de Python, .NET, Tesseract, archivo descargado o engine Prisma detiene el build.

## Comprobar el equipo de build

Terminal: PowerShell. Directorio: raíz del checkout.

```powershell
node --version
pnpm --version
python --version
dotnet --version
tesseract --version
tesseract --list-langs
curl.exe --version
tar.exe --version
```

El resultado debe coincidir con la tabla y `tesseract --list-langs` debe incluir `eng`, `spa` y `osd`. Si PowerShell bloquea `pnpm.ps1`, usa `pnpm.cmd`; los scripts internos se lanzan con `ExecutionPolicy Bypass` mediante el comando de `package.json`.

Antes de compilar, revisa además los dos bloqueos de publicación confirmados:

- decidir y documentar si la distribución de PyMuPDF cumple AGPL-3.0 o usa una licencia comercial de Artifex;
- completar la prueba externa en Windows x64 limpio y sin red.

## Construir

Terminal: PowerShell. Directorio: raíz del checkout.

```powershell
pnpm install --frozen-lockfile
pnpm dist:windows
```

El primer comando materializa exactamente `pnpm-lock.yaml`. El segundo **elimina y recrea** `dist/dm-forge-win-x64/`, por lo que cualquier artefacto anterior en esa ruta se pierde. También usa `.next/`, `.runtime-cache/` y `packaging/prisma-cli/node_modules/` como salidas ignoradas por Git.

El script ejecuta, en orden:

1. build standalone de Next.js y materialización de dependencias trazadas de pnpm;
2. bundle del bootstrap SRD idempotente;
3. instalación aislada del Prisma CLI de producción y verificación del engine;
4. descarga/verificación y staging de Node.js y PostgreSQL;
5. creación del worker Python único mediante PyInstaller;
6. copia de Tesseract y datos `eng`, `spa`, `osd` verificados;
7. publicación autocontenida del launcher con la versión de `package.json`;
8. copia de licencias y avisos;
9. eliminación de `.env*`, source maps, datos privados y enlaces no portables;
10. creación de `SIZE_REPORT.txt` y ejecución automática de `dist:check`.

El éxito termina con `DM Forge standalone distribution created at ...` y produce:

```text
dist/dm-forge-win-x64/
|-- DMForge.exe
|-- VERSION
|-- SIZE_REPORT.txt
|-- runtime-versions.json
|-- app/                  Next.js standalone + bootstrap SRD
|-- prisma/               schema, configuración y migraciones
|-- prisma-cli/           CLI de migración de producción
|-- runtime/
|   |-- node/node.exe
|   |-- postgres/{bin,lib,share}/
|   |-- pdf-worker/dmforge-pdf-worker.exe
|   `-- tesseract/{tesseract.exe,tessdata/}
`-- licenses/             avisos y licencias de runtimes/dependencias
```

No debe contener `.env`, `.git`, PDF, `storage/private`, base de desarrollo, credenciales, fixtures, source maps o paquetes de desarrollo.

## Validar el artefacto

### How the distribution build works — reproducción por etapas

El script completo es [scripts/dist-windows.ps1](../scripts/dist-windows.ps1). No lo cargues con dot-sourcing para obtener sus helpers: ejecutaría también el build y el borrado inicial. Los bloques siguientes son **operaciones de construcción para una tarea futura**, contrastadas con sus llamadas reales; no se ejecutan en v0.3.6. Permiten reproducir etapas, pero no convierten una carpeta parcial en un artifact publicable.

Desde la raíz, prepara variables para una carpeta **nueva y vacía**. Si ya existe, detente: no mezcles etapas con un build anterior.

```powershell
$repoRoot = (Get-Location).Path
$manualRoot = Join-Path $repoRoot 'dist\dm-forge-manual-win-x64'
if (Test-Path -LiteralPath $manualRoot) { throw 'El destino manual debe ser nuevo' }
$appDestination = Join-Path $manualRoot 'app'
$versions = Get-Content -Raw packaging/runtime-versions.json | ConvertFrom-Json
$package = Get-Content -Raw package.json | ConvertFrom-Json
New-Item -ItemType Directory -Path $appDestination -Force | Out-Null
pnpm build
if ($LASTEXITCODE -ne 0) { throw 'Next build failed' }
```

**Next y dependencias:** copia el contenido de `.next/standalone` a `app`, `.next/static` a `app/.next/static` y `data/srd-5.1` a `app/data/srd-5.1`. Si hay `app/storage/private` trazado, exclúyelo: nunca es un recurso del programa. En Windows/pnpm, materializa `.next/standalone/node_modules/.pnpm/node_modules` en `app/node_modules` como hace `Copy-DirectoryContents`, antes de retirar `.pnpm` del destino comprobado. Copiar los junctions tal cual deja dependencias del checkout. La función de copia del script y `dist:check` son parte esencial de esta etapa, no optimizaciones opcionales.

El bootstrap se genera separadamente, con dependencias externas resueltas por esos node_modules:

```powershell
pnpm exec esbuild scripts/import-srd.ts --bundle --platform=node --format=esm --target=node24 --packages=external --outfile="$appDestination\bootstrap-srd.mjs"
pnpm install --dir packaging/prisma-cli --prod --frozen-lockfile --ignore-scripts
```

**Prisma:** el script comprueba `packaging/prisma-cli/node_modules/@prisma/engines/schema-engine-windows.exe`. Si falta, ejecuta `node scripts/postinstall.js` desde esa carpeta de engines; después exige el hash `prisma.schemaEngineWindowsSha256` del manifiesto. Copia package.json/node_modules a `prisma-cli`, y schema/migrations/config a `prisma`. El launcher usa ese CLI de producción con su Node y `migrate deploy`, no genera migraciones ni siembra la campaña de ejemplo.

**Node y PostgreSQL:** `Get-VerifiedDownload` descarga con `curl.exe -fL --retry 3` sólo cuando el archivo no está en `.runtime-cache/downloads`, verifica SHA-256 incluso si ya existe y falla ante discrepancia. Para reproducir una descarga usa siempre URL y hash del manifiesto; por ejemplo, este bloque comprueba el Node ya descargado:

```powershell
$nodeArchive = Join-Path $repoRoot ".runtime-cache\downloads\node-v$($versions.node.version)-win-x64.zip"
$actualHash = (Get-FileHash -LiteralPath $nodeArchive -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $versions.node.sha256.ToLowerInvariant()) { throw 'Node SHA-256 mismatch' }
```

`tar.exe -xf` extrae `node.exe` y LICENSE del ZIP Node al cache; se copian a `runtime/node` y `licenses/Node.js-LICENSE.txt`. El ZIP PostgreSQL se extrae con los miembros `pgsql/bin`, `pgsql/lib`, `pgsql/share`, `pgsql/server_license.txt`; se copian a `runtime/postgres/{bin,lib,share}` y licenses. No copies un clúster inicializado. `initdb` se ejecuta en el primer arranque final, bajo el data root, con UTF8/locale C, usuario dmforge y autenticación scram-sha-256. El launcher guarda puertos dinámicos, configura loopback, usa `pg_ctl`, espera `pg_isready` y crea la base si falta.

**Worker Python:** entrypoint `tools/pdf_import/process.py`, dependencias exactas en `requirements-build.txt`; el spec se genera, no hay un spec fuente que mantener. Para reproducir sólo esa etapa (estas carpetas auxiliares pueden recrearse por PyInstaller):

```powershell
python -m venv .runtime-cache/pdf-worker-venv
$workerPython = Join-Path $repoRoot '.runtime-cache\pdf-worker-venv\Scripts\python.exe'
& $workerPython -m pip install --disable-pip-version-check --requirement tools/pdf_import/requirements-build.txt
& $workerPython -m PyInstaller --noconfirm --clean --onefile --noupx --name dmforge-pdf-worker --paths $repoRoot --distpath .runtime-cache/pdf-worker-dist --workpath .runtime-cache/pdf-worker-build --specpath .runtime-cache/pdf-worker-spec tools/pdf_import/process.py
```

Antes comprueba `python --version` = 3.11.9. El script oficial verifica esa igualdad y errores de cada etapa. La salida es `.runtime-cache/pdf-worker-dist/dmforge-pdf-worker.exe`, copiada a `runtime/pdf-worker`. `--onefile` incluye Python y librerías; Tesseract permanece externo al EXE. Copia también LICENSE de Python y licencias de site-packages, como `Copy-LicenseFiles`.

**Tesseract:** entrada local UB Mannheim fijada, localizada por `DMFORGE_TESSERACT_SOURCE` o PATH. El manifiesto registra origen y hash del instalador, pero el script no instala ni verifica ese instalador: comprueba la versión del ejecutable de entrada. Copia tesseract.exe y DLLs del directorio; descarga/verifica individualmente eng/spa/osd de tessdata_fast 4.1.0 y los coloca en `runtime/tesseract/tessdata`. `eng`/`spa` reconocen texto, `osd` orientación. No dependas de idiomas de la máquina final.

**Launcher:** C#/.NET 8 en `launcher/DMForge.Launcher.csproj`, SDK fijado por `global.json`. Reproduce la llamada de publicación:

```powershell
dotnet publish launcher/DMForge.Launcher.csproj --configuration Release --runtime win-x64 --self-contained true --output .runtime-cache/launcher-publish -p:PublishSingleFile=true -p:Version=$($package.version)
```

Copia `.runtime-cache/launcher-publish/DMForge.exe` a la raíz del artifact. `Program.cs` gestiona instancia/comandos; `LauncherHost.cs` controla DB → migraciones → SRD → servidor → salud → navegador. Mantiene hijos, supervisa cierres, protege apagado con token y detiene Next antes de `pg_ctl stop -m fast`. .NET no necesita estar instalado en el destino.

**Finalización:** recoge licencias Node/PostgreSQL/Python/Tesseract/.NET y paquetes JS/Python, THIRD_PARTY_NOTICES, `VERSION` desde package.json y runtime-versions.json. Retira `.env*` y `.map` del destino comprobado, rechaza contenido privado y junctions, y calcula tamaños como en el script. No borres paths calculados sin comprobar su raíz. Los checks no sustituyen una copia correcta ni generan archivos que faltan.

Para una carpeta completa preparada manualmente, diagnóstico sin crear binarios:

```powershell
& "$manualRoot\runtime\node\node.exe" --version
$env:DMFORGE_TESSERACT_EXE = "$manualRoot\runtime\tesseract\tesseract.exe"
$env:TESSDATA_PREFIX = "$manualRoot\runtime\tesseract\tessdata"
$env:PRIVATE_STORAGE_PATH = Join-Path $repoRoot '.runtime-cache\manual-worker-check'
& $env:DMFORGE_TESSERACT_EXE --list-langs
& "$manualRoot\runtime\pdf-worker\dmforge-pdf-worker.exe" --check
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dist-check.ps1 -ArtifactPath $manualRoot
```

Usa una terminal dedicada para estos overrides. El check del worker acredita entorno, no parsing completo; después hacen falta runtime/smoke y Windows limpio con el artifact completo. El flujo oficial `pnpm dist:windows` sigue siendo la forma de automatizar las mismas etapas y comprobaciones.

### Alcance exacto de dist:check

Comprueba archivos obligatorios, SHA-256 del engine Prisma, `.git`, `.env*`, PDFs, `storage/private`, source maps, reparse points, cinco paquetes de desarrollo (`eslint`, `typescript`, `vitest`, `tsx`, `tailwindcss`) y presencia de licencias Python. Después ejecuta `DMForge.exe --runtime-check` con data root aislado. No compara el hash de todos los binarios ni detecta secretos arbitrarios dentro de cualquier archivo; tampoco certifica ausencia general de logs o bases.

Inspección manual adicional desde la raíz, sin mostrar contenidos potencialmente privados:

```powershell
Get-ChildItem -LiteralPath .\dist\dm-forge-win-x64 -Recurse -Force |
  Where-Object { $_.Name -eq '.git' -or $_.Name -like '.env*' -or $_.Extension -in '.pdf','.log' -or $_.FullName -match '[\\/]storage[\\/]private|[\\/]data[\\/]postgres|[\\/]config[\\/]dmforge.json' } |
  Select-Object FullName
```

Espera cero coincidencias. Revisa además el inventario completo y procedencia de archivos desconocidos: una búsqueda por nombre no acredita ausencia de credenciales.

Terminal: PowerShell. Directorio: raíz del checkout. No cambies `ArtifactPath` salvo que hayas movido la carpeta completa.

```powershell
pnpm dist:check
pnpm runtime:check
pnpm dist:smoke
```

- `dist:check` comprueba estructura, contenido prohibido, enlaces, dependencias, engine Prisma, runtimes, idiomas y licencias. También ejecuta diagnóstico del launcher con datos aislados en `.runtime-cache/dist-check-data`.
- `runtime:check` vuelve a comprobar ejecutables y datos empaquetados sin arrancar la aplicación completa.
- `dist:smoke` bloquea la descarga del engine, recrea raíces de prueba bajo `.runtime-cache`, hace primer y segundo arranque, verifica puertos/clúster/persistencia, y procesa PDF sintéticos nativo y escaneado. Usa el Python del equipo para generar los fixtures y escribe `SMOKE_REPORT.txt` dentro del artefacto.

Los tres deben terminar con código cero y mensajes `passed`. El build ya llama a `dist:check`, pero repetirlo antes de comprimir deja explícita la validación del artefacto final.

La prueba de subida HTTP de 256 MiB pertenece a `pnpm test`; el smoke empaquetado no la ejecuta actualmente. Antes de publicar se mantiene como comprobación manual una subida grande contra el puerto dinámico, seguida de `/api/health` e inspección del trabajo. El fixture debe ser sintético y permanecer fuera del ZIP.

## Comprobación manual de arranque

En PowerShell, desde la raíz:

```powershell
Set-Location .\dist\dm-forge-win-x64
.\DMForge.exe
```

Resultado esperado en el primer arranque:

1. la consola muestra comprobación de runtime, inicialización de PostgreSQL, migraciones y SRD;
2. `/api/health` queda sano dentro de la espera de salud de 90 segundos, después de DB/migraciones;
3. se abre el navegador en `http://127.0.0.1:<puerto>`;
4. se puede crear una campaña y consultar el SRD;
5. `Q` detiene primero Next.js y después PostgreSQL.

Ejecuta de nuevo `DMForge.exe` y confirma que la campaña sigue allí. La información mutable debe aparecer en `%LOCALAPPDATA%\DMForge`, nunca dentro del artefacto. Revisa `logs/launcher.log`, `server.log`, `postgres.log` y `pdf-worker.log` ante cualquier fallo.

Este arranque en el equipo de build no demuestra que falten dependencias preinstaladas. El gate final usa Windows Sandbox o una VM Windows x64 limpia:

1. Copia el artefacto completo a la VM con red desactivada.
2. Ejecuta como usuario normal, sin instalar runtimes.
3. Confirma primer arranque, creación de campaña, SRD y un PDF ficticio nativo y otro escaneado.
4. Cierra con `Q`, vuelve a arrancar y confirma datos, puertos y documentos.
5. Sustituye sólo la carpeta de programa por otro build compatible y confirma que `%LOCALAPPDATA%\DMForge` sobrevive.
6. Confirma en el Administrador de tareas que no quedan procesos Node/PostgreSQL después de la parada.

Registra sistema, hash del ZIP, versión, resultados y cualquier aviso de SmartScreen. No declares publicada la versión hasta completar este gate.

## Datos del usuario final

Los archivos de programa se resuelven respecto a `DMForge.exe`; lo mutable se guarda por defecto en:

```text
%LOCALAPPDATA%\DMForge\
|-- data/postgres/
|-- storage/private/{documents,imports,pages}/
|-- logs/{launcher,server,postgres,pdf-worker}.log
|-- config/dmforge.json
|-- runtime/
`-- backups/                    creada, sin backup/restauración implementados
```

El launcher rota los logs conocidos al inicializar su logger; no equivale a rotación continua de todos los streams durante la ejecución. El launcher no pretende registrar contraseñas o texto extraído y redacta URLs PostgreSQL. Sustituir el programa conserva esta carpeta. `DMFORGE_PORTABLE=1` mueve datos a `user-data` junto al EXE, pero no aporta migración ni backup y debe aplicarse de forma coherente en cada arranque.

El primer arranque crea una contraseña aleatoria de 192 bits, el clúster, base, configuración de loopback, migraciones y SRD. Los siguientes reutilizan estado y sólo cambian un puerto guardado si es inválido u ocupado. La base no se instala como servicio y `DATABASE_URL` existe sólo en memoria de procesos hijo.

Una única instancia por usuario se controla mediante mutex. `O` reabre el navegador; `Q`/`Ctrl+C` usa la ruta local protegida de apagado y `pg_ctl stop -m fast`. PostgreSQL WAL recupera cierres abruptos, pero no existe todavía un backup/restore soportado.

## Preparar los artefactos de una release

Sigue la [checklist manual](release-process.md); v0.3.6 no ejecuta estos pasos. Una vez aprobado el commit y superados los gates, desde la raíz:

```powershell
$version = (Get-Content -Raw .\package.json | ConvertFrom-Json).version
$zip = ".\dist\dm-forge-win-x64-v$version.zip"
Compress-Archive -LiteralPath .\dist\dm-forge-win-x64 -DestinationPath $zip -Force
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
"$hash  $(Split-Path -Leaf $zip)" | Set-Content -Encoding ascii "$zip.sha256.txt"
Get-FileHash -Algorithm SHA256 -LiteralPath $zip
```

Distribuye la carpeta completa comprimida y checksum. Tag, commit, versión y artifact deben corresponder; descarga y verifica adjuntos publicados. No hay workflow GitHub automatizado en el repositorio.

## Limitaciones y bloqueos confirmados

- PyMuPDF se ofrece bajo AGPL-3.0 o licencia comercial de Artifex; hay que confirmar la vía compatible antes de distribuir.
- Falta registrar una prueba externa satisfactoria en Windows x64 limpio y sin red.
- `DMForge.exe` y el worker PyInstaller no están firmados; SmartScreen/Defender puede pedir confirmación o dar falsos positivos. No se deben eludir protecciones.
- No hay MSI, `Setup.exe`, actualización automática, firma, backup/restauración ni migración asistida de datos.
- No hay artefacto comprometido en Git ni release 0.3.0 publicada según el estado local revisado.
- Windows mínimo, tamaño final y métricas de arranque dependen del artefacto y deben quedar registrados en los reportes/gate, no adivinarse.

## Estado de verificación de esta guía

Contrastada con scripts, launcher, manifiestos y configuración. El build de distribución y sus gates no se ejecutan en v0.3.6 para no generar ni modificar el artifact. Esta inspección no certifica el portable; consulta [verificación documental](documentation-validation.md).
