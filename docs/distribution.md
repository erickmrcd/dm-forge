# Distribución manual para Windows x64

DM Forge 0.3.0 conserva la aplicación web local y la empaqueta como una carpeta portable, capaz de funcionar sin Internet. No es un instalador: no registra servicios, no escribe en `Program Files`, no cambia `PATH`, no crea exclusiones antivirus y no necesita privilegios de administrador en el equipo final.

Estado actual: el código y los scripts existen, pero 0.3.0 sigue sin publicarse, este checkout no contiene `dist/` y durante esta revisión no se generó ningún ejecutable o instalador.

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

También deben estar disponibles `curl.exe` y `tar.exe`, incluidos en Windows moderno, y acceso a Internet cuando `.runtime-cache/` no contenga ya los archivos verificados. El script descarga Node, PostgreSQL, datos `eng`/`spa`/`osd`, engine Prisma y licencias, y comprueba los SHA-256 versionados. No descarga ni instala nada en el equipo final.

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
2. `/api/health` queda sano antes de 90 segundos;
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

Los logs rotan a `.1` después de 5 MiB. El launcher no pretende registrar contraseñas o texto extraído y redacta URLs PostgreSQL. Sustituir el programa conserva esta carpeta. `DMFORGE_PORTABLE=1` mueve datos a `user-data` junto al EXE, pero no aporta migración ni backup y debe aplicarse de forma coherente en cada arranque.

El primer arranque crea una contraseña aleatoria de 192 bits, el clúster, base, configuración de loopback, migraciones y SRD. Los siguientes reutilizan estado y sólo cambian un puerto guardado si es inválido u ocupado. La base no se instala como servicio y `DATABASE_URL` existe sólo en memoria de procesos hijo.

Una única instancia por usuario se controla mediante mutex. `O` reabre el navegador; `Q`/`Ctrl+C` usa la ruta local protegida de apagado y `pg_ctl stop -m fast`. PostgreSQL WAL recupera cierres abruptos, pero no existe todavía un backup/restore soportado.

## Preparar los artefactos de una release

No ejecutes estos pasos hasta resolver licencia y clean-machine gate. Terminal: PowerShell. Directorio: raíz del checkout.

1. Confirma que `VERSION`, la UI y el launcher deben usar la misma versión. La fuente única es `version` en `package.json`; `src/lib/version.ts` la importa y `scripts/dist-windows.ps1` la escribe en `VERSION` y la pasa al launcher. Cuando decidas publicar otra versión, cambia `package.json` en una tarea de release separada, regenera lo que corresponda sin saltarte el lockfile y mueve `[Unreleased]` en `CHANGELOG.md`. Esta tarea documental conserva 0.3.0.

2. Construye y ejecuta todos los gates anteriores. Conserva `SIZE_REPORT.txt` y `SMOKE_REPORT.txt` dentro de la carpeta.

3. Comprime la carpeta completa y genera un checksum:

   ```powershell
   $version = (Get-Content -Raw .\package.json | ConvertFrom-Json).version
   $zip = ".\dist\dm-forge-win-x64-v$version.zip"
   Compress-Archive -LiteralPath .\dist\dm-forge-win-x64 -DestinationPath $zip -Force
   $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
   "$hash  $(Split-Path -Leaf $zip)" | Set-Content -Encoding ascii "$zip.sha256.txt"
   Get-FileHash -Algorithm SHA256 -LiteralPath $zip
   ```

   Espera el ZIP `dist/dm-forge-win-x64-v<versión>.zip`, su `*.sha256.txt` y el mismo hash mostrado en consola. Distribuye el ZIP, no un `DMForge.exe` aislado.

4. En GitHub, crea un tag anotado `v<versión>` sobre el commit aprobado para release y una release cuyo target sea ese mismo commit. Adjunta el ZIP y el checksum. Las notas deben resumir `CHANGELOG.md`, requisitos Windows x64, arranque con `DMForge.exe`, parada con `Q`, ubicación de datos, ausencia de firma/instalador/backup y resultados del clean-machine gate. Marca prerelease si todavía queda un gate.

5. Descarga los adjuntos desde GitHub en una ubicación limpia, recalcula SHA-256 y repite al menos el arranque manual. Así se verifica exactamente lo publicado y no sólo la carpeta local.

No hay workflow `.github/` que automatice build, firma o release; todo este procedimiento es manual. Esta guía no autoriza publicar desde una rama de trabajo ni sustituye la revisión de cambios, tags y release que haga la persona responsable.

## Limitaciones y bloqueos confirmados

- PyMuPDF se ofrece bajo AGPL-3.0 o licencia comercial de Artifex; hay que confirmar la vía compatible antes de distribuir.
- Falta registrar una prueba externa satisfactoria en Windows x64 limpio y sin red.
- `DMForge.exe` y el worker PyInstaller no están firmados; SmartScreen/Defender puede pedir confirmación o dar falsos positivos. No se deben eludir protecciones.
- No hay MSI, `Setup.exe`, actualización automática, firma, backup/restauración ni migración asistida de datos.
- No hay artefacto comprometido en Git ni release 0.3.0 publicada según el estado local revisado.
- Windows mínimo, tamaño final y métricas de arranque dependen del artefacto y deben quedar registrados en los reportes/gate, no adivinarse.

## Estado de verificación de esta guía

Revisado en código: `scripts/dist-windows.ps1`, `dist-check.ps1`, `runtime-check.ps1`, `dist-smoke.ps1`, launcher, manifiestos fijados, `package.json`, `.gitignore`, `CHANGELOG.md` y configuración Next/Prisma. Ejecutado: consultas de versiones y configuración Compose. No ejecutado: instalación, build, checks de distribución, compresión, launcher, PDF empaquetado, prueba grande, Sandbox, firma, tag o release. El entorno de revisión no tenía Tesseract ni .NET SDK 8.0.302 exacto y no permitía inicializar Corepack.
